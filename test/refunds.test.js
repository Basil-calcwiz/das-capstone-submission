import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { Clock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createEventService } from '../src/services/eventService.js';
import { WaitlistService } from '../src/services/waitlistService.js';
import { runMaintenanceJob } from '../src/jobs/maintenance.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

describe('Build 8: Pure Refund Policy boundaries', () => {
  const startsAt = new Date('2026-12-10T12:00:00.000Z');

  it('boundary: exactly 7 days before event gives 100% refund', () => {
    const now = new Date(startsAt.getTime() - 7 * MS_PER_DAY);
    const { refundCents, percent } = calculateRefund({ amountCents: 10000, startsAt, now });
    assert.equal(percent, 100);
    assert.equal(refundCents, 10000);
  });

  it('boundary: 6 days 23 hours before event gives 50% refund', () => {
    const now = new Date(startsAt.getTime() - (6 * MS_PER_DAY + 23 * MS_PER_HOUR));
    const { refundCents, percent } = calculateRefund({ amountCents: 10000, startsAt, now });
    assert.equal(percent, 50);
    assert.equal(refundCents, 5000);
  });

  it('boundary: exactly 2 days before event gives 50% refund', () => {
    const now = new Date(startsAt.getTime() - 2 * MS_PER_DAY);
    const { refundCents, percent } = calculateRefund({ amountCents: 10000, startsAt, now });
    assert.equal(percent, 50);
    assert.equal(refundCents, 5000);
  });

  it('boundary: 1 day 23 hours before event gives 0% refund', () => {
    const now = new Date(startsAt.getTime() - (1 * MS_PER_DAY + 23 * MS_PER_HOUR));
    const { refundCents, percent } = calculateRefund({ amountCents: 10000, startsAt, now });
    assert.equal(percent, 0);
    assert.equal(refundCents, 0);
  });

  it('throws EVENT_STARTED once the event has started or passed', () => {
    const atStart = new Date(startsAt.getTime());
    assert.throws(
      () => calculateRefund({ amountCents: 10000, startsAt, now: atStart }),
      (err) => err.code === 'EVENT_STARTED',
    );

    const afterStart = new Date(startsAt.getTime() + 1000);
    assert.throws(
      () => calculateRefund({ amountCents: 10000, startsAt, now: afterStart }),
      (err) => err.code === 'EVENT_STARTED',
    );
  });

  it('rounds fractional cents down with Math.floor', () => {
    const now = new Date(startsAt.getTime() - 3 * MS_PER_DAY); // 50%
    const { refundCents } = calculateRefund({ amountCents: 999, startsAt, now });
    assert.equal(refundCents, 499); // 999 * 0.5 = 499.5 -> floor is 499
  });
});

for (const [repoName, makeRepo] of [
  ['memory repository', () => createMemoryRepository()],
  ['sqlite repository', () => createSqliteRepository()],
]) {
  describe(`Build 8: Refunds, Waitlist, and Maintenance (${repoName})`, () => {
    it('S09: cancels a paid booking, applies refund policy, and releases seats exactly once', async () => {
      const clock = new Clock();
      clock.set('2026-11-01T12:00:00Z');
      const repository = makeRepo();
      const paymentGateway = createMockPaymentGateway();
      const waitlistService = new WaitlistService({ repository, now: () => clock.now() });
      const eventService = createEventService({ repository });
      const bookingService = createBookingService({
        repository,
        paymentGateway,
        waitlistService,
        allowPaidCancellation: true,
        now: () => clock.now(),
      });

      // Organizer creates and publishes event starting in 10 days
      const event = await eventService.createEvent('org-1', {
        title: 'Festival',
        city: 'Lagos',
        startsAt: '2026-11-11T12:00:00Z',
      });
      const tier = await eventService.addTier('org-1', event.id, {
        name: 'VIP',
        priceCents: 10000,
        capacity: 5,
      });
      await eventService.publishEvent('org-1', event.id);

      // Ada books 2 tickets and pays
      const booking = await bookingService.book('ada', { tierId: tier.id, quantity: 2 });
      await bookingService.pay('ada', booking.reference, { paymentToken: 'tok_success' });

      assert.equal((await repository.findTier(tier.id)).sold, 2);

      // Event is 10 days away -> 100% refund
      const cancelled = await bookingService.cancel('ada', booking.reference);
      assert.equal(cancelled.status, 'refunded');
      assert.equal(cancelled.refundCents, 20000);
      assert.equal(cancelled.refundPercent, 100);

      // Seats are released
      assert.equal((await repository.findTier(tier.id)).sold, 0);

      // Cancelling again must be rejected and must NOT release seats a second time
      await assert.rejects(async () => {
        await bookingService.cancel('ada', booking.reference);
      }, (err) => err.code === 'INVALID_TRANSITION' || err.code === 'INVALID_STATE');

      assert.equal((await repository.findTier(tier.id)).sold, 0);
      repository.close();
    });

    it('S11 & S12: Waitlist FIFO ordering, seat offers, and offer expiration', async () => {
      const clock = new Clock();
      clock.set('2026-11-01T10:00:00Z');
      const repository = makeRepo();
      const paymentGateway = createMockPaymentGateway();
      const waitlistService = new WaitlistService({ repository, now: () => clock.now() });
      const eventService = createEventService({ repository });
      const bookingService = createBookingService({
        repository,
        paymentGateway,
        waitlistService,
        allowPaidCancellation: true,
        now: () => clock.now(),
      });

      const event = await eventService.createEvent('org-1', {
        title: 'Tech Meetup',
        city: 'Abuja',
        startsAt: '2026-11-15T10:00:00Z',
      });
      const tier = await eventService.addTier('org-1', event.id, {
        name: 'General',
        priceCents: 2000,
        capacity: 1,
      });
      await eventService.publishEvent('org-1', event.id);

      // S11: trying to join waitlist while seats remain is rejected with NOT_SOLD_OUT
      await assert.rejects(async () => {
        await waitlistService.join({ userId: 'user-a', tierId: tier.id, quantity: 1 });
      }, (err) => err.code === 'NOT_SOLD_OUT');

      // Sell the last seat
      const firstBooking = await bookingService.book('user-first', { tierId: tier.id, quantity: 1 });
      await bookingService.pay('user-first', firstBooking.reference, { paymentToken: 'tok_success' });

      // Now tier is sold out. Three users join in order A, B, C
      const entryA = await waitlistService.join({ userId: 'user-a', tierId: tier.id, quantity: 1 });
      const entryB = await waitlistService.join({ userId: 'user-b', tierId: tier.id, quantity: 1 });
      await waitlistService.join({ userId: 'user-c', tierId: tier.id, quantity: 1 });

      // S11: Repeated join by same user is rejected with ALREADY_ON_WAITLIST
      await assert.rejects(async () => {
        await waitlistService.join({ userId: 'user-a', tierId: tier.id, quantity: 1 });
      }, (err) => err.code === 'ALREADY_ON_WAITLIST');

      // First booking cancels, freeing the seat
      await bookingService.cancel('user-first', firstBooking.reference);

      // S12: A (not B or C) is offered the seat, and seat is held for A
      const updatedA = await repository.findWaitlistEntry(entryA.id);
      assert.equal(updatedA.status, 'offered');
      const updatedB = await repository.findWaitlistEntry(entryB.id);
      assert.equal(updatedB.status, 'waiting');

      // The freed seat is now held for A (sold is 1)
      assert.equal((await repository.findTier(tier.id)).sold, 1);

      // Advance clock past the 10-minute hold deadline (15 minutes later)
      clock.advance(15 * 60 * 1000);

      // S12: A tries to accept expired offer -> rejected with OFFER_EXPIRED, passes to B
      await assert.rejects(async () => {
        await waitlistService.acceptOffer('user-a', entryA.id);
      }, (err) => err.code === 'OFFER_EXPIRED');

      const afterExpireB = await repository.findWaitlistEntry(entryB.id);
      assert.equal(afterExpireB.status, 'offered', 'Seat should now be offered to B');

      // B accepts the offer
      const acceptedB = await waitlistService.acceptOffer('user-b', entryB.id);
      assert.equal(acceptedB.status, 'accepted');

      repository.close();
    });

    it('S10: Maintenance job cancels expired pending holds and releases seats to waitlist', async () => {
      const clock = new Clock();
      clock.set('2026-11-01T12:00:00Z');
      const repository = makeRepo();
      const waitlistService = new WaitlistService({ repository, now: () => clock.now() });
      const eventService = createEventService({ repository });
      const bookingService = createBookingService({
        repository,
        waitlistService,
        now: () => clock.now(),
      });

      const event = await eventService.createEvent('org-1', {
        title: 'Expo',
        city: 'Lagos',
        startsAt: '2026-12-01T12:00:00Z',
      });
      const tier = await eventService.addTier('org-1', event.id, {
        name: 'Pass',
        priceCents: 3000,
        capacity: 1,
      });
      await eventService.publishEvent('org-1', event.id);

      // Book seat, but leave unpaid (pending)
      const booking = await bookingService.book('unpaid-user', { tierId: tier.id, quantity: 1 });
      assert.equal((await repository.findTier(tier.id)).sold, 1);

      // Waitlist user waiting
      const waitUser = await waitlistService.join({ userId: 'wait-user', tierId: tier.id, quantity: 1 });

      // Clock advances 20 minutes (exceeding 10 min hold)
      clock.advance(20 * 60 * 1000);

      // Run background maintenance job
      const result = await runMaintenanceJob({
        repository,
        waitlistService,
        holdTimeSeconds: 600,
        now: () => clock.now(),
      });

      assert.equal(result.cancelledBookingsCount, 1);

      // Booking status became cancelled
      const expiredBooking = await repository.findBookingByReference(booking.reference);
      assert.equal(expiredBooking.status, 'cancelled');

      // The seat was immediately offered to wait-user!
      const offered = await repository.findWaitlistEntry(waitUser.id);
      assert.equal(offered.status, 'offered');

      repository.close();
    });
  });
}
