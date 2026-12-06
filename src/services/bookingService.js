// Booking rules for the API: book, pay (mock), cancel.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { runMaintenanceJob } from '../jobs/maintenance.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { requireActor } from './eventService.js';

export const DEFAULT_HOLD_SECONDS = 10 * 60;

function toPublicBooking(booking, holdTimeSeconds = DEFAULT_HOLD_SECONDS) {
  const { id, userId, chargeId, ...visible } = booking;
  if (booking.status === 'pending' && booking.createdAt) {
    visible.holdUntil = new Date(new Date(booking.createdAt).getTime() + holdTimeSeconds * 1000).toISOString();
  }
  if (booking.status === 'paid' || booking.status === 'checked_in') {
    try {
      visible.ticketToken = signTicketToken({
        reference: booking.reference,
        issuedAt: booking.paidAt || booking.createdAt,
      });
    } catch {
      // Ignored if unconfigured in tests
    }
  }
  return visible;
}

export function createBookingService({
  repository,
  paymentGateway,
  waitlistService,
  allowPaidCancellation = false,
  holdTimeSeconds = DEFAULT_HOLD_SECONDS,
  now = () => new Date(),
}) {
  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  async function expireStaleHolds() {
    if (typeof repository.listExpiredPendingBookings !== 'function') return;
    await runMaintenanceJob({ repository, waitlistService, holdTimeSeconds, now });
  }

  return {
    expireStaleHolds,

    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      // Lazy expiry: immediately free expired holds before checking room.
      await expireStaleHolds();

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      // One atomic step decides who gets the seats. No check before it: a check
      // here would read a number that may already be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        // Read again only to say how many seats are left in the message.
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      try {
        return toPublicBooking(await repository.insertBooking(booking), holdTimeSeconds);
      } catch (error) {
        // The seats are ours but the booking was not saved: give them back.
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference), holdTimeSeconds);
    },

    async listUserBookings(actorId) {
      const userId = requireActor(actorId);
      await expireStaleHolds();
      const bookings = await repository.listBookingsForUser(userId);
      return bookings.map((b) => toPublicBooking(b, holdTimeSeconds));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      const currentTime = now();

      // Lazy hold expiry check (S10): if the hold window has elapsed, release seats immediately
      // and return BOOKING_EXPIRED even before the background maintenance interval ticks.
      if (booking.status === 'pending' && booking.createdAt) {
        const expiresAtMs = new Date(booking.createdAt).getTime() + holdTimeSeconds * 1000;
        if (currentTime.getTime() > expiresAtMs) {
          const transitioned = await repository.transitionBookingStatus(
            booking.reference,
            'pending',
            'cancelled',
            { cancelledAt: currentTime.toISOString() },
          );
          if (transitioned) {
            await repository.releaseSeats(booking.tierId, booking.quantity);
            if (waitlistService) {
              await waitlistService.offerNextSeats(booking.tierId);
            }
          }
          throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired. Please reserve seats again.');
        }
      }

      // Paying a paid or cancelled booking is refused before any money moves.
      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      // The booking reference is the idempotency key: even if two pay requests
      // race past the check above, the gateway charges only once.
      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        // The booking stays pending, so the attendee can try again.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: now().toISOString() };
      return toPublicBooking(await repository.updateBooking(paid));
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);

      if (booking.status === 'paid' && !allowPaidCancellation) {
        throw new DomainError('INVALID_STATE', 'Only unpaid bookings can be cancelled for now');
      }

      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('INVALID_TRANSITION', 'Booking is already cancelled or refunded');
      }

      const currentTime = now();
      const cancelledAt = currentTime.toISOString();

      if (booking.status === 'pending') {
        assertTransition(booking.status, 'cancelled');
        const transitioned = await repository.transitionBookingStatus(
          booking.reference,
          'pending',
          'cancelled',
          { cancelledAt },
        );
        if (!transitioned) {
          throw new DomainError('INVALID_STATE', 'Booking status was modified concurrently');
        }
        await repository.releaseSeats(booking.tierId, booking.quantity);
        if (waitlistService) {
          await waitlistService.offerNextSeats(booking.tierId);
        }
        return toPublicBooking({ ...booking, status: 'cancelled', cancelledAt });
      }

      if (booking.status === 'paid') {
        const event = await repository.findEvent(booking.eventId);
        const { refundCents, percent } = calculateRefund({
          amountCents: booking.amountCents,
          startsAt: event.startsAt,
          now: currentTime,
        });

        const targetStatus = refundCents > 0 ? 'refunded' : 'cancelled';
        assertTransition('paid', targetStatus);

        const transitioned = await repository.transitionBookingStatus(
          booking.reference,
          'paid',
          targetStatus,
          { cancelledAt },
        );
        if (!transitioned) {
          throw new DomainError('INVALID_STATE', 'Booking status was modified concurrently');
        }

        if (refundCents > 0 && paymentGateway && paymentGateway.refund && booking.chargeId) {
          await paymentGateway.refund({
            chargeId: booking.chargeId,
            amountCents: refundCents,
          });
        }

        await repository.releaseSeats(booking.tierId, booking.quantity);
        if (waitlistService) {
          await waitlistService.offerNextSeats(booking.tierId);
        }

        return toPublicBooking({
          ...booking,
          status: targetStatus,
          cancelledAt,
          refundCents,
          refundPercent: percent,
        });
      }

      throw new DomainError('INVALID_TRANSITION', `Cannot cancel a ${booking.status} booking`);
    },
  };
}
