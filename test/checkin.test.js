import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Clock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createBookingService } from '../src/services/bookingService.js';
import { CheckinService } from '../src/services/checkinService.js';
import { createEventService } from '../src/services/eventService.js';
import { SECURITY_HEADERS } from '../src/http/securityHeaders.js';
import { createAppServer } from '../src/http/app.js';
import { createTicketingServer } from '../src/server.js';

const TEST_SECRET = 'test-ticket-secret-for-build-9-security-verification';

describe('Build 9: Ticket Token cryptographic signing & verification', () => {
  it('signs and verifies a valid token payload with constant-time HMAC-SHA256', () => {
    const issuedAt = '2026-11-24T12:00:00.000Z';
    const token = signTicketToken({ reference: 'ABCD1234', issuedAt }, { secret: TEST_SECRET });

    assert.equal(typeof token, 'string');
    assert.equal(token.split('.').length, 2);

    const payload = verifyTicketToken(token, { secret: TEST_SECRET });
    assert.equal(payload.reference, 'ABCD1234');
    assert.equal(payload.issuedAt, issuedAt);
  });

  it('payload holds ONLY reference and issuedAt (no name, email, or PII)', () => {
    const token = signTicketToken({ reference: 'REF5678' }, { secret: TEST_SECRET });
    const payload = verifyTicketToken(token, { secret: TEST_SECRET });
    assert.deepEqual(Object.keys(payload).sort(), ['issuedAt', 'reference']);
  });

  it('rejects a forged or tampered token with INVALID_TOKEN', () => {
    const validToken = signTicketToken({ reference: 'REAL1234' }, { secret: TEST_SECRET });
    const [payloadB64, sig] = validToken.split('.');

    // Tamper with payload (e.g. change reference)
    const tamperedPayloadB64 = Buffer.from(JSON.stringify({ reference: 'FAKE9999', issuedAt: new Date().toISOString() })).toString('base64url');
    const forgedToken = `${tamperedPayloadB64}.${sig}`;

    assert.throws(
      () => verifyTicketToken(forgedToken, { secret: TEST_SECRET }),
      (err) => err.code === 'INVALID_TOKEN',
    );

    // Tamper with signature
    const corruptSigToken = `${payloadB64}.${sig.slice(0, -4)}xxxx`;
    assert.throws(
      () => verifyTicketToken(corruptSigToken, { secret: TEST_SECRET }),
      (err) => err.code === 'INVALID_TOKEN',
    );

    // Completely wrong secret
    assert.throws(
      () => verifyTicketToken(validToken, { secret: 'different-secret-attacker-key-12345678' }),
      (err) => err.code === 'INVALID_TOKEN',
    );
  });
});

for (const [repoName, makeRepo] of [
  ['memory repository', () => createMemoryRepository()],
  ['sqlite repository', () => createSqliteRepository()],
]) {
  describe(`Build 9: Staff Check-in Service (${repoName})`, () => {
    async function setupEventAndBooking({ repo, allowPaidCancellation = true, now } = {}) {
      const paymentGateway = createMockPaymentGateway();
      const eventService = createEventService({ repository: repo });
      const bookingService = createBookingService({
        repository: repo,
        paymentGateway,
        allowPaidCancellation,
        now,
      });
      const checkinService = new CheckinService({
        repository: repo,
        now,
        secret: TEST_SECRET,
      });

      const event = await eventService.createEvent('org-1', {
        title: 'Festival 2026',
        city: 'Lagos',
        startsAt: '2026-12-15T18:00:00Z',
      });
      const tier = await eventService.addTier('org-1', event.id, {
        name: 'VIP Entry',
        priceCents: 5000,
        capacity: 10,
      });
      await eventService.publishEvent('org-1', event.id);
      await repo.assignStaffToEvent(event.id, 'staff-1');

      const booking = await bookingService.book('attendee-1', { tierId: tier.id, quantity: 2 });
      await bookingService.pay('attendee-1', booking.reference, { paymentToken: 'tok_success' });

      const token = signTicketToken({ reference: booking.reference }, { secret: TEST_SECRET });

      return { event, tier, booking, token, checkinService, bookingService };
    }

    it('S14: Staff successfully checks in a paid booking and records checkin time', async () => {
      const clock = new Clock();
      clock.set('2026-12-15T17:30:00Z');
      const repo = makeRepo();
      const { booking, token, checkinService } = await setupEventAndBooking({
        repo,
        now: () => clock.now(),
      });

      const result = await checkinService.checkIn({
        actorId: 'staff-1',
        actorRole: 'staff',
        token,
      });

      assert.equal(result.status, 'checked_in');
      assert.equal(result.reference, booking.reference);
      assert.equal(result.checkedInAt, '2026-12-15T17:30:00.000Z');

      const updated = await repo.findBookingByReference(booking.reference);
      assert.equal(updated.status, 'checked_in');
      assert.equal(updated.checkedInAt, '2026-12-15T17:30:00.000Z');

      repo.close();
    });

    it('S14: Attendee role attempting check-in is rejected with FORBIDDEN', async () => {
      const repo = makeRepo();
      const { token, checkinService } = await setupEventAndBooking({ repo });

      await assert.rejects(
        async () => {
          await checkinService.checkIn({
            actorId: 'attendee-1',
            actorRole: 'attendee',
            token,
          });
        },
        (err) => err.code === 'FORBIDDEN',
      );

      repo.close();
    });

    it('S14: Ticket for a different event is rejected with INVALID_STATE', async () => {
      const repo = makeRepo();
      const { token, checkinService } = await setupEventAndBooking({ repo });

      await assert.rejects(
        async () => {
          await checkinService.checkIn({
            actorId: 'staff-1',
            actorRole: 'staff',
            token,
            eventId: 'some-other-event-id',
          });
        },
        (err) => err.code === 'INVALID_STATE',
      );

      repo.close();
    });

    it('S15: Duplicate scan of already checked-in ticket is rejected with DUPLICATE_SCAN', async () => {
      const clock = new Clock();
      clock.set('2026-12-15T17:00:00Z');
      const repo = makeRepo();
      const { token, checkinService } = await setupEventAndBooking({
        repo,
        now: () => clock.now(),
      });

      // First scan: succeeds
      await checkinService.checkIn({ actorId: 'staff-1', actorRole: 'staff', token });

      // Advance time by 10 minutes
      clock.advance(10 * 60 * 1000);

      // Second scan: rejected as duplicate, reveals first scan time
      await assert.rejects(
        async () => {
          await checkinService.checkIn({ actorId: 'staff-1', actorRole: 'staff', token });
        },
        (err) => err.code === 'DUPLICATE_SCAN' && err.details?.checkedInAt === '2026-12-15T17:00:00.000Z',
      );

      repo.close();
    });

    it('S15: Cancelled or refunded ticket is rejected with INVALID_STATE', async () => {
      const repo = makeRepo();
      const { booking, token, checkinService, bookingService } = await setupEventAndBooking({ repo });

      // Attendee cancels paid booking (refund issued)
      await bookingService.cancel('attendee-1', booking.reference);

      await assert.rejects(
        async () => {
          await checkinService.checkIn({ actorId: 'staff-1', actorRole: 'staff', token });
        },
        (err) => err.code === 'INVALID_STATE',
      );

      repo.close();
    });

    it('S15: Two staff scanning the same code at the same moment: exactly ONE is admitted', async () => {
      const repo = makeRepo();
      const { token, checkinService } = await setupEventAndBooking({ repo });

      // Run two simultaneous check-ins
      const results = await Promise.allSettled([
        checkinService.checkIn({ actorId: 'staff-1', actorRole: 'staff', token }),
        checkinService.checkIn({ actorId: 'staff-1', actorRole: 'staff', token }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      assert.equal(fulfilled.length, 1, 'Exactly one scan must succeed');
      assert.equal(rejected.length, 1, 'Exactly one scan must be rejected');
      assert.equal(rejected[0].reason.code, 'DUPLICATE_SCAN');

      repo.close();
    });

    it('S15+: checkInBatch synchronizes multiple offline-buffered scans', async () => {
      const repo = makeRepo();
      const { booking, token, checkinService } = await setupEventAndBooking({ repo });

      const batchResult = await checkinService.checkInBatch({
        actorId: 'staff-1',
        actorRole: 'staff',
        items: [
          { token, offlineScannedAt: '2026-12-15T18:00:00.000Z' },
          { token: 'invalid.token.string', offlineScannedAt: '2026-12-15T18:01:00.000Z' },
        ],
      });

      assert.equal(batchResult.processed, 2);
      assert.equal(batchResult.successful.length, 1);
      assert.equal(batchResult.successful[0].reference, booking.reference);
      assert.equal(batchResult.failed.length, 1);
      assert.equal(batchResult.failed[0].code, 'INVALID_TOKEN');

      repo.close();
    });
  });
}

describe('Build 9: Security Headers & Rate Limiting', () => {
  it('applies Content-Security-Policy, nosniff, and Referrer-Policy headers', async () => {
    const server = createAppServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const res = await fetch(`${baseUrl}/health`);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      const csp = res.headers.get('content-security-policy');
      assert.ok(csp.includes("default-src 'self'"));
      assert.ok(csp.includes("script-src 'self'"));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('rate limiter restricts rapid requests exceeding threshold', () => {
    let fakeTime = 1000000;
    const limiter = createRateLimiter({
      windowMs: 60000,
      maxRequests: 3,
      now: () => fakeTime,
    });

    const ip = '192.168.1.100';
    assert.equal(limiter.check(ip), true);
    assert.equal(limiter.check(ip), true);
    assert.equal(limiter.check(ip), true);
    // 4th request in same window is rejected
    assert.equal(limiter.check(ip), false);

    assert.throws(
      () => limiter.assertNotLimited(ip),
      (err) => err.code === 'RATE_LIMITED',
    );

    // Advance past window (61 seconds)
    fakeTime += 61000;
    assert.equal(limiter.check(ip), true);
  });
});

describe('Nigerian Payment Methods (Mock Gateway)', () => {
  it('charges successfully with Verve, Bank Transfer, and USSD tokens', async () => {
    const gateway = createMockPaymentGateway();

    // Verve Card Success
    const resVerve = await gateway.charge({
      amountCents: 500000,
      paymentToken: 'tok_verve_success',
      idempotencyKey: 'verve-1',
    });
    assert.equal(resVerve.status, 'succeeded');

    // Bank Transfer Success
    const resTransfer = await gateway.charge({
      amountCents: 1500000,
      paymentToken: 'tok_bank_transfer',
      idempotencyKey: 'transfer-1',
    });
    assert.equal(resTransfer.status, 'succeeded');

    // USSD Success
    const resUssd = await gateway.charge({
      amountCents: 200000,
      paymentToken: 'tok_ussd_success',
      idempotencyKey: 'ussd-1',
    });
    assert.equal(resUssd.status, 'succeeded');

    // Verve Card Declined
    const resDeclined = await gateway.charge({
      amountCents: 500000,
      paymentToken: 'tok_verve_declined',
      idempotencyKey: 'verve-2',
    });
    assert.equal(resDeclined.status, 'declined');
    assert.equal(resDeclined.reason, 'Verve card declined by issuer');
  });
});
