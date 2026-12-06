import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Clock } from '../src/lib/clock.js';
import { assertTicketSecretConfigured } from '../src/lib/ticketToken.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createTicketingServer } from '../src/server.js';

async function startTestServer(options = {}) {
  const server = createTicketingServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    server,
    baseUrl,
    async call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => null);
      return { status: res.status, body: json, headers: res.headers };
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

for (const [repoName, makeRepo] of [
  ['memory repository', () => createMemoryRepository()],
  ['sqlite repository', () => createSqliteRepository()],
]) {
  describe(`Phase 1 Security & Role Isolation (${repoName})`, () => {
    it('enforces default-deny: newly registered unassigned staff gets 403 FORBIDDEN on check-in', async () => {
      const repo = makeRepo();
      const app = await startTestServer({ repository: repo, allowPaidCancellation: true });

      try {
        const orgA = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Org A', email: 'orga@test.ng', password: 'Password123!', role: 'organizer' },
        })).body;

        const attendee = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Ada', email: 'ada@test.ng', password: 'Password123!', role: 'attendee' },
        })).body;

        const unassignedStaff = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Rogue Staff', email: 'rogue@test.ng', password: 'Password123!', role: 'staff' },
        })).body;

        const assignedStaff = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Gate Staff', email: 'gate@test.ng', password: 'Password123!', role: 'staff' },
        })).body;

        // Staff cannot create events
        const staffCreate = await app.call('POST', '/api/events', {
          token: unassignedStaff.token,
          body: { title: 'Illegal Event', city: 'Lagos', startsAt: '2027-05-01T10:00:00Z' },
        });
        assert.equal(staffCreate.status, 403);
        assert.equal(staffCreate.body.error.code, 'FORBIDDEN');

        // Org A creates, adds tier, publishes
        const ev = (await app.call('POST', '/api/events', {
          token: orgA.token,
          body: { title: 'Lagos Summit', city: 'Lagos', venue: 'Landmark', startsAt: '2027-05-01T10:00:00Z' },
        })).body;
        const tier = (await app.call('POST', `/api/events/${ev.id}/tiers`, {
          token: orgA.token,
          body: { name: 'General', priceCents: 500000, capacity: 10 },
        })).body;
        await app.call('POST', `/api/events/${ev.id}/publish`, { token: orgA.token });

        // Attendee books, pays, gets signed QR token
        const booking = (await app.call('POST', '/api/bookings', {
          token: attendee.token,
          body: { tierId: tier.id, quantity: 1 },
        })).body;
        await app.call('POST', `/api/bookings/${booking.reference}/pay`, {
          token: attendee.token,
          body: { paymentToken: 'tok_success' },
        });
        const qr = (await app.call('GET', `/api/bookings/${booking.reference}/token`, {
          token: attendee.token,
        })).body;

        // Unassigned newly registered staff MUST be rejected with 403 FORBIDDEN (default-deny)
        const denied = await app.call('POST', '/api/checkin', {
          token: unassignedStaff.token,
          body: { token: qr.token },
        });
        assert.equal(denied.status, 403);
        assert.equal(denied.body.error.code, 'FORBIDDEN');

        // Org A assigns Gate Staff -> check-in succeeds
        const assignRes = await app.call('POST', `/api/events/${ev.id}/staff`, {
          token: orgA.token,
          body: { email: 'gate@test.ng' },
        });
        assert.equal(assignRes.status, 201);

        const admitted = await app.call('POST', '/api/checkin', {
          token: assignedStaff.token,
          body: { token: qr.token },
        });
        assert.equal(admitted.status, 200);
        assert.equal(admitted.body.status, 'checked_in');
      } finally {
        await app.close();
        repo.close();
      }
    });

    it('isolates organizer event edits, bookings, and staff assignment across organizers', async () => {
      const repo = makeRepo();
      const clock = new Clock();
      clock.set('2026-12-06T12:00:00Z');
      const app = await startTestServer({ repository: repo, clock });

      try {
        const orgA = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Org A', email: 'orga2@test.ng', password: 'Password123!', role: 'organizer' },
        })).body;
        const orgB = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Org B', email: 'orgb2@test.ng', password: 'Password123!', role: 'organizer' },
        })).body;
        const attendee = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'User', email: 'user2@test.ng', password: 'Password123!', role: 'attendee' },
        })).body;
        await app.call('POST', '/api/auth/signup', {
          body: { name: 'Staff', email: 'staff2@test.ng', password: 'Password123!', role: 'staff' },
        });

        const ev = (await app.call('POST', '/api/events', {
          token: orgA.token,
          body: { title: 'Original Title', city: 'Lagos', venue: 'VI', startsAt: '2027-05-01T10:00:00Z' },
        })).body;

        // Org B cannot edit Org A's event
        const badEdit = await app.call('PATCH', `/api/events/${ev.id}`, {
          token: orgB.token,
          body: { title: 'Hijacked' },
        });
        assert.equal(badEdit.status, 403);

        // Org B cannot view Org A's event bookings
        const badBookings = await app.call('GET', `/api/events/${ev.id}/bookings`, {
          token: orgB.token,
        });
        assert.equal(badBookings.status, 403);

        // Org B cannot assign staff to Org A's event
        const badAssign = await app.call('POST', `/api/events/${ev.id}/staff`, {
          token: orgB.token,
          body: { email: 'staff2@test.ng' },
        });
        assert.equal(badAssign.status, 403);

        // Org A cannot silently promote an attendee to staff
        const promoteAttendee = await app.call('POST', `/api/events/${ev.id}/staff`, {
          token: orgA.token,
          body: { email: 'user2@test.ng' },
        });
        assert.equal(promoteAttendee.status, 400);
        assert.equal(promoteAttendee.body.error.code, 'VALIDATION');

        // Org A cannot move startsAt into the past
        const pastEdit = await app.call('PATCH', `/api/events/${ev.id}`, {
          token: orgA.token,
          body: { startsAt: '2026-12-01T10:00:00Z' },
        });
        assert.equal(pastEdit.status, 400);
        assert.equal(pastEdit.body.error.code, 'VALIDATION');

        // Org A validly edits event & reads own bookings
        const goodEdit = await app.call('PATCH', `/api/events/${ev.id}`, {
          token: orgA.token,
          body: { title: 'Updated Title', venue: 'Landmark Centre' },
        });
        assert.equal(goodEdit.status, 200);
        assert.equal(goodEdit.body.title, 'Updated Title');

        const ownBookings = await app.call('GET', `/api/events/${ev.id}/bookings`, {
          token: orgA.token,
        });
        assert.equal(ownBookings.status, 200);
        assert.deepEqual(ownBookings.body.bookings, []);
      } finally {
        await app.close();
        repo.close();
      }
    });

    it('S10 lazy expiry: paying an expired hold before maintenance tick returns BOOKING_EXPIRED and frees seats', async () => {
      const repo = makeRepo();
      const clock = new Clock();
      clock.set('2026-12-06T12:00:00Z');
      const app = await startTestServer({ repository: repo, clock });

      try {
        const org = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Org', email: 'orgexp@test.ng', password: 'Password123!', role: 'organizer' },
        })).body;
        const att = (await app.call('POST', '/api/auth/signup', {
          body: { name: 'Att', email: 'attexp@test.ng', password: 'Password123!', role: 'attendee' },
        })).body;

        const ev = (await app.call('POST', '/api/events', {
          token: org.token,
          body: { title: 'Expiry Fest', city: 'Lagos', startsAt: '2027-05-01T10:00:00Z' },
        })).body;
        const tier = (await app.call('POST', `/api/events/${ev.id}/tiers`, {
          token: org.token,
          body: { name: 'Single Seat', priceCents: 100000, capacity: 1 },
        })).body;
        await app.call('POST', `/api/events/${ev.id}/publish`, { token: org.token });

        const booking = (await app.call('POST', '/api/bookings', {
          token: att.token,
          body: { tierId: tier.id, quantity: 1 },
        })).body;
        assert.equal(booking.status, 'pending');
        assert.ok(booking.holdUntil, 'Pending booking should expose holdUntil');

        // Advance clock 11 minutes (past 10-min hold) WITHOUT running maintenance interval
        clock.advance(11 * 60 * 1000);

        const payRes = await app.call('POST', `/api/bookings/${booking.reference}/pay`, {
          token: att.token,
          body: { paymentToken: 'tok_success' },
        });
        assert.equal(payRes.status, 409);
        assert.equal(payRes.body.error.code, 'BOOKING_EXPIRED');

        // Seat was released immediately!
        const evAfter = (await app.call('GET', `/api/events/${ev.id}`)).body;
        assert.equal(evAfter.tiers[0].seatsLeft, 1);
      } finally {
        await app.close();
        repo.close();
      }
    });
  });
}

describe('Phase 1 Production Safety Checks', () => {
  it('in NODE_ENV=production: missing TICKET_SECRET throws CONFIG_ERROR and /api/meta reports demoMode=false', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.TICKET_SECRET;
    process.env.NODE_ENV = 'production';
    delete process.env.TICKET_SECRET;

    const app = await startTestServer({ repository: createMemoryRepository() });
    try {
      assert.throws(
        () => assertTicketSecretConfigured(),
        (err) => err.code === 'CONFIG_ERROR',
      );

      const meta = await app.call('GET', '/api/meta');
      assert.equal(meta.status, 200);
      assert.deepEqual(meta.body, { demoMode: false });
    } finally {
      await app.close();
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.TICKET_SECRET = prevSecret;
    }
  });
});
