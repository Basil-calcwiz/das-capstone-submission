import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';

describe('Build 7: Password hashing and Token libraries', () => {
  it('hashes passwords with scrypt and a unique salt', async () => {
    const hash1 = await hashPassword('supersecret123');
    const hash2 = await hashPassword('supersecret123');
    assert.notEqual(hash1, hash2, 'Two hashes of the same password must have different salts');

    const isValid = await verifyPassword('supersecret123', hash1);
    assert.equal(isValid, true);

    const isInvalid = await verifyPassword('wrongpassword', hash1);
    assert.equal(isInvalid, false);
  });

  it('rejects passwords shorter than 8 characters', async () => {
    await assert.rejects(async () => {
      await hashPassword('short');
    }, /Password must be at least 8 characters/);
  });

  it('signs and verifies HS256 tokens with expiration', () => {
    const token = signToken({ userId: 'u1', role: 'attendee' }, { expiresInSeconds: 60 });
    const payload = verifyToken(token);
    assert.equal(payload.userId, 'u1');
    assert.equal(payload.role, 'attendee');
    assert.ok(payload.exp > Math.floor(Date.now() / 1000));
  });

  it('rejects expired tokens', () => {
    const token = signToken({ userId: 'u1', role: 'attendee' }, { expiresInSeconds: -10 });
    assert.throws(() => verifyToken(token), /Token has expired/);
  });

  it('rejects forged or edited tokens', () => {
    const token = signToken({ userId: 'u1', role: 'attendee' });
    const parts = token.split('.');
    const forged = `${parts[0]}.${parts[1]}.badsignature`;
    assert.throws(() => verifyToken(forged), /Invalid token signature/);
  });

  it('rejects non-HS256 algorithm headers', () => {
    const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const fakePayload = Buffer.from(JSON.stringify({ userId: 'u1' })).toString('base64url');
    const token = `${fakeHeader}.${fakePayload}.sig`;
    assert.throws(() => verifyToken(token), /Unsupported or invalid token algorithm/);
  });
});

for (const [repoName, makeRepo] of [
  ['memory repository', () => createMemoryRepository()],
  ['sqlite repository', () => createSqliteRepository()],
]) {
  describe(`Build 7: Authentication & Access Control (${repoName})`, () => {
    let server;
    let baseUrl;

    before(async () => {
      server = createTicketingServer({ repository: makeRepo() });
      await new Promise((resolve) => server.listen(0, resolve));
      baseUrl = `http://localhost:${server.address().port}`;
    });

    after(async () => {
      await new Promise((resolve) => server.close(resolve));
    });

    async function call(method, path, { token, body } = {}) {
      const headers = {};
      if (token) headers['authorization'] = `Bearer ${token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => null);
      return { status: res.status, data };
    }

    it('S01: signup creates attendee, returns signed token, and rejects duplicate email', async () => {
      const res1 = await call('POST', '/api/auth/signup', {
        body: { email: 'ada@example.com', password: 'password123', name: 'Ada' },
      });
      assert.equal(res1.status, 201);
      assert.ok(res1.data.token, 'Must return a token');
      assert.equal(res1.data.user.email, 'ada@example.com');
      assert.equal(res1.data.user.role, 'attendee');
      assert.equal(res1.data.user.passwordHash, undefined, 'Must NEVER return passwordHash');

      // Duplicate email
      const res2 = await call('POST', '/api/auth/signup', {
        body: { email: 'ADA@example.com', password: 'password123', name: 'Ada Copy' },
      });
      assert.equal(res2.status, 400);
      assert.equal(res2.data.error.code, 'EMAIL_TAKEN');
    });

    it('S01: login returns token with valid credentials, rejects invalid with identical message', async () => {
      // Create user
      await call('POST', '/api/auth/signup', {
        body: { email: 'bayo@example.com', password: 'securepassword', role: 'attendee' },
      });

      // Successful login
      const okRes = await call('POST', '/api/auth/login', {
        body: { email: 'bayo@example.com', password: 'securepassword' },
      });
      assert.equal(okRes.status, 200);
      assert.ok(okRes.data.token);

      // Wrong password
      const wrongPass = await call('POST', '/api/auth/login', {
        body: { email: 'bayo@example.com', password: 'wrongpassword' },
      });
      assert.equal(wrongPass.status, 400);
      assert.equal(wrongPass.data.error.code, 'INVALID_CREDENTIALS');

      // Unknown email
      const wrongEmail = await call('POST', '/api/auth/login', {
        body: { email: 'nonexistent@example.com', password: 'securepassword' },
      });
      assert.equal(wrongEmail.status, 400);
      assert.equal(wrongEmail.data.error.code, 'INVALID_CREDENTIALS');

      // Exact same message for both cases
      assert.equal(wrongPass.data.error.message, wrongEmail.data.error.message);
    });

    it('S01: protected routes reject missing, expired or forged tokens with UNAUTHENTICATED', async () => {
      // Missing token
      const noToken = await call('GET', '/api/auth/me');
      assert.equal(noToken.status, 401);
      assert.equal(noToken.data.error.code, 'UNAUTHENTICATED');

      // Forged token
      const forged = await call('GET', '/api/auth/me', { token: 'bad.token.here' });
      assert.equal(forged.status, 401);
      assert.equal(forged.data.error.code, 'UNAUTHENTICATED');

      // Expired token
      const expiredToken = signToken({ userId: 'dummy', role: 'attendee' }, { expiresInSeconds: -5 });
      const expired = await call('GET', '/api/auth/me', { token: expiredToken });
      assert.equal(expired.status, 401);
      assert.equal(expired.data.error.code, 'UNAUTHENTICATED');
    });

    it('S13: attendee accounts cannot create events (FORBIDDEN)', async () => {
      const attendeeRes = await call('POST', '/api/auth/signup', {
        body: { email: 'guest@example.com', password: 'password123', role: 'attendee' },
      });
      const attendeeToken = attendeeRes.data.token;

      const createRes = await call('POST', '/api/events', {
        token: attendeeToken,
        body: { title: 'Unauthorized Event', city: 'Lagos', startsAt: '2026-12-05' },
      });
      assert.equal(createRes.status, 403);
      assert.equal(createRes.data.error.code, 'FORBIDDEN');
    });

    it('S13: organizer can create event, but another organizer cannot edit it', async () => {
      const org1 = (await call('POST', '/api/auth/signup', {
        body: { email: 'org1@example.com', password: 'password123', role: 'organizer' },
      })).data;

      const org2 = (await call('POST', '/api/auth/signup', {
        body: { email: 'org2@example.com', password: 'password123', role: 'organizer' },
      })).data;

      // Org 1 creates event
      const eventRes = await call('POST', '/api/events', {
        token: org1.token,
        body: { title: 'Org1 Event', city: 'Lagos', startsAt: '2026-12-05' },
      });
      assert.equal(eventRes.status, 201);
      const eventId = eventRes.data.id;

      // Org 2 tries to add tier to Org 1 event
      const addTierRes = await call('POST', `/api/events/${eventId}/tiers`, {
        token: org2.token,
        body: { name: 'VIP', priceCents: 5000, capacity: 50 },
      });
      assert.equal(addTierRes.status, 403);
      assert.equal(addTierRes.data.error.code, 'FORBIDDEN');
    });

    it('S13: attendees see only their own bookings; attendee B cannot read or cancel attendee A booking', async () => {
      const org = (await call('POST', '/api/auth/signup', {
        body: { email: 'fest_org@example.com', password: 'password123', role: 'organizer' },
      })).data;

      const attendeeA = (await call('POST', '/api/auth/signup', {
        body: { email: 'userA@example.com', password: 'password123', role: 'attendee' },
      })).data;

      const attendeeB = (await call('POST', '/api/auth/signup', {
        body: { email: 'userB@example.com', password: 'password123', role: 'attendee' },
      })).data;

      // Setup event and tier
      const event = (await call('POST', '/api/events', {
        token: org.token,
        body: { title: 'Public Festival', city: 'Abuja', startsAt: '2026-12-10' },
      })).data;

      const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
        token: org.token,
        body: { name: 'General', priceCents: 2000, capacity: 20 },
      })).data;

      await call('POST', `/api/events/${event.id}/publish`, { token: org.token });

      // Attendee A books
      const bookingA = (await call('POST', '/api/bookings', {
        token: attendeeA.token,
        body: { tierId: tier.id, quantity: 2 },
      })).data;

      assert.ok(bookingA.reference);

      // Attendee B tries to view Attendee A's booking
      const viewRes = await call('GET', `/api/bookings/${bookingA.reference}`, {
        token: attendeeB.token,
      });
      assert.equal(viewRes.status, 403);
      assert.equal(viewRes.data.error.code, 'FORBIDDEN');

      // Attendee B tries to cancel Attendee A's booking
      const cancelRes = await call('POST', `/api/bookings/${bookingA.reference}/cancel`, {
        token: attendeeB.token,
      });
      assert.equal(cancelRes.status, 403);
      assert.equal(cancelRes.data.error.code, 'FORBIDDEN');

      // Attendee A lists their bookings
      const listA = await call('GET', '/api/bookings', { token: attendeeA.token });
      assert.equal(listA.status, 200);
      assert.equal(listA.data.bookings.length, 1);
      assert.equal(listA.data.bookings[0].reference, bookingA.reference);

      // Attendee B lists their bookings (empty)
      const listB = await call('GET', '/api/bookings', { token: attendeeB.token });
      assert.equal(listB.status, 200);
      assert.equal(listB.data.bookings.length, 0);
    });
  });
}
