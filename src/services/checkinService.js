import { DomainError } from '../domain/errors.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export class CheckinService {
  #repo;
  #now;
  #secret;

  constructor({ repository, now = () => new Date(), secret } = {}) {
    this.#repo = repository;
    this.#now = typeof now === 'function' ? now : () => now;
    this.#secret = secret;
  }

  /**
   * Check in a ticket by verifying its token, enforcing event context (optional eventId),
   * and atomically updating status from paid to checked_in.
   *
   * @param {object} params
   * @param {string} params.actorRole - 'staff' or 'organizer'
   * @param {string} params.token - signed ticket token
   * @param {string} [params.eventId] - optional event filter to prevent cross-event entry
   * @returns {Promise<object>}
   */
  async checkIn({ actorId, actorRole, token, eventId } = {}) {
    if (actorRole !== 'staff' && actorRole !== 'organizer') {
      throw new DomainError('FORBIDDEN', 'Only staff or organizers can check in tickets');
    }

    // 1. Verify token signature and integrity
    const payload = verifyTicketToken(token, { secret: this.#secret });
    const reference = payload.reference;

    // 2. Load booking & enforce event context + strict default-deny authorization
    const bookingBefore = await this.#repo.findBookingByReference(reference);
    if (!bookingBefore) {
      throw new DomainError('NOT_FOUND', 'Booking not found');
    }

    if (eventId && bookingBefore.eventId !== eventId) {
      throw new DomainError('INVALID_STATE', 'Ticket is for a different event');
    }

    if (actorRole === 'staff') {
      const assigned = actorId && (await this.#repo.isStaffAssignedToEvent(bookingBefore.eventId, actorId));
      if (!assigned) {
        throw new DomainError('FORBIDDEN', 'You are not assigned to scan tickets for this event');
      }
    } else if (actorRole === 'organizer') {
      const event = await this.#repo.findEvent(bookingBefore.eventId);
      if (!event || event.organizerId !== actorId) {
        throw new DomainError('FORBIDDEN', 'Organizers can only check in tickets for their own events');
      }
    }

    // 3. Atomic single UPDATE status check-in: exactly one request can transition from 'paid'
    const currentTime = this.#now().toISOString();
    const updated = await this.#repo.checkInBooking(reference, currentTime);

    if (updated) {
      return {
        status: 'checked_in',
        reference: bookingBefore.reference,
        eventId: bookingBefore.eventId,
        tierId: bookingBefore.tierId,
        quantity: bookingBefore.quantity,
        checkedInAt: currentTime,
      };
    }

    // 4. Update failed: inspect state to give exact error
    const booking = await this.#repo.findBookingByReference(reference);
    if (booking.status === 'checked_in') {
      const err = new DomainError('DUPLICATE_SCAN', `Ticket was already checked in at ${booking.checkedInAt}`);
      err.details = { checkedInAt: booking.checkedInAt };
      throw err;
    }

    if (booking.status === 'cancelled' || booking.status === 'refunded') {
      throw new DomainError('INVALID_STATE', `Booking has been ${booking.status}`);
    }

    if (booking.status === 'pending') {
      throw new DomainError('INVALID_STATE', 'Booking is not paid');
    }

    throw new DomainError('INVALID_STATE', `Cannot check in a ${booking.status} ticket`);
  }

  /**
   * Process a batch of offline-queued ticket check-ins (e.g. after network reconnection at venue).
   *
   * @param {object} params
   * @param {string} params.actorRole
   * @param {Array<{ token: string, eventId?: string, offlineScannedAt?: string }>} params.items
   * @returns {Promise<{ processed: number, successful: Array<object>, failed: Array<object> }>}
   */
  async checkInBatch({ actorId, actorRole, items = [] } = {}) {
    if (actorRole !== 'staff' && actorRole !== 'organizer') {
      throw new DomainError('FORBIDDEN', 'Only staff or organizers can sync offline check-ins');
    }

    const successful = [];
    const failed = [];

    for (const item of items) {
      try {
        const result = await this.checkIn({
          actorId,
          actorRole,
          token: item.token,
          eventId: item.eventId,
        });
        successful.push({
          ...result,
          offlineScannedAt: item.offlineScannedAt,
        });
      } catch (err) {
        failed.push({
          token: item.token,
          code: err.code || 'ERROR',
          message: err.message,
          details: err.details,
          offlineScannedAt: item.offlineScannedAt,
        });
      }
    }

    return {
      processed: items.length,
      successful,
      failed,
    };
  }
}
