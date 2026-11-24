// API routes. Each handler only translates HTTP into a service call and the
// result back into HTTP. No business rules here.

import { DomainError } from '../domain/errors.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { getUserFromRequest, requireRole, requireUser } from './guards.js';
import { openApiDocument } from './openapi.js';

// Resolve actor ID from bearer token or legacy x-user-id header
const userId = (request) => {
  const authUser = getUserFromRequest(request);
  return authUser?.id || request?.headers?.['x-user-id'];
};

// Query strings are always text. Turn the number and flag fields into real
// types, and let the domain rules decide whether they are valid.
function toNumber(value) {
  return value === undefined || value === '' ? undefined : Number(value);
}

function searchCriteria(query) {
  return {
    q: query.q,
    city: query.city,
    from: query.from,
    to: query.to,
    maxPriceCents: toNumber(query.maxPriceCents),
    onlyAvailable: query.onlyAvailable === 'true' || query.onlyAvailable === '1',
  };
}

export function registerApiRoutes(
  router,
  { eventService, bookingService, authService, waitlistService, checkinService },
) {
  const loginLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 50 });
  const checkinLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 100 });

  router.get('/openapi.json', () => ({ status: 200, body: openApiDocument }));

  // --- BUILD 7 AUTHENTICATION ROUTES ---
  if (authService) {
    router.post('/api/auth/signup', async ({ body }) => ({
      status: 201,
      body: await authService.signup(body || {}),
    }));

    router.post('/api/auth/login', async ({ request, body }) => {
      const clientIp = request?.socket?.remoteAddress || request?.headers?.['x-forwarded-for'] || '127.0.0.1';
      loginLimiter.assertNotLimited(clientIp, 'Too many login attempts. Please wait a minute and try again.');
      return {
        status: 200,
        body: await authService.login(body || {}),
      };
    });

    router.get('/api/auth/me', async ({ request }) => {
      const user = requireUser(request);
      return {
        status: 200,
        body: await authService.me(user.id),
      };
    });

    router.get('/api/bookings', async ({ request }) => {
      const actorId = userId(request);
      if (!actorId) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }
      return {
        status: 200,
        body: { bookings: await bookingService.listUserBookings(actorId) },
      };
    });
  }

  // --- BUILD 8 WAITLIST ROUTES ---
  if (waitlistService) {
    router.get('/api/waitlist', async ({ request, query }) => {
      const actorId = userId(request);
      if (!actorId) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }
      if (query?.tierId) {
        const entry = await waitlistService.getStatus(actorId, query.tierId);
        return { status: 200, body: entry || null };
      }
      return { status: 200, body: null };
    });

    router.post('/api/waitlist', async ({ request, body }) => {
      const actorId = userId(request);
      if (!actorId) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }
      const entry = await waitlistService.join({
        userId: actorId,
        tierId: body?.tierId,
        quantity: body?.quantity || 1,
      });
      return { status: 201, body: entry };
    });

    router.post('/api/waitlist/:id/accept', async ({ request, params }) => {
      const actorId = userId(request);
      if (!actorId) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }
      const entry = await waitlistService.acceptOffer(actorId, params.id);
      return { status: 200, body: entry };
    });
  }

  // --- EVENTS ---
  router.post('/api/events', async ({ request, body }) => {
    const authUser = getUserFromRequest(request);
    if (authUser && !authUser.isLegacy && authUser.role && authUser.role !== 'organizer' && authUser.role !== 'staff') {
      throw new DomainError('FORBIDDEN', 'Only organizers can create events');
    }
    return {
      status: 201,
      body: await eventService.createEvent(userId(request), body),
    };
  });

  router.get('/api/events', async ({ query }) => ({
    status: 200,
    body: { events: await eventService.searchPublishedEvents(searchCriteria(query), query.sort || 'date') },
  }));

  router.get('/api/events/:id', async ({ request, params }) => ({
    status: 200,
    body: await eventService.getEvent(userId(request), params.id),
  }));

  router.post('/api/events/:id/tiers', async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(userId(request), params.id, body),
  }));

  router.post('/api/events/:id/publish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent(userId(request), params.id),
  }));

  router.post('/api/events/:id/unpublish', async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(userId(request), params.id),
  }));

  router.post('/api/bookings', async ({ request, body }) => ({
    status: 201,
    body: await bookingService.book(userId(request), body),
  }));

  router.get('/api/bookings/:reference', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBooking(userId(request), params.reference),
  }));

  router.get('/api/bookings/:reference/token', async ({ request, params }) => {
    const actorId = userId(request);
    if (!actorId) {
      throw new DomainError('UNAUTHENTICATED', 'Authentication required');
    }
    const booking = await bookingService.getBooking(actorId, params.reference);
    if (booking.status !== 'paid' && booking.status !== 'checked_in') {
      throw new DomainError('INVALID_STATE', 'Ticket token is only available for paid bookings');
    }
    const token = signTicketToken({
      reference: booking.reference,
      issuedAt: booking.paidAt || booking.createdAt,
    });
    return { status: 200, body: { token, reference: booking.reference } };
  });

  router.post('/api/bookings/:reference/pay', async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.pay(userId(request), params.reference, body),
  }));

  router.post('/api/bookings/:reference/cancel', async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancel(userId(request), params.reference),
  }));

  // --- BUILD 9 CHECK-IN ROUTES ---
  if (checkinService) {
    router.post('/api/checkin', async ({ request, body }) => {
      const clientIp = request?.socket?.remoteAddress || request?.headers?.['x-forwarded-for'] || '127.0.0.1';
      checkinLimiter.assertNotLimited(clientIp, 'Too many check-in attempts. Please slow down.');

      const authUser = getUserFromRequest(request);
      const actorId = userId(request);
      if (!actorId && !authUser) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }

      const role =
        authUser?.role ||
        (actorId?.startsWith('staff')
          ? 'staff'
          : actorId?.startsWith('org')
          ? 'organizer'
          : 'attendee');

      const token = body?.token || body?.qrCode || body?.code;
      if (!token) {
        throw new DomainError('VALIDATION', 'Ticket token is required');
      }

      const result = await checkinService.checkIn({
        actorRole: role,
        token,
        eventId: body?.eventId,
      });

      return { status: 200, body: result };
    });

    router.post('/api/checkin/batch', async ({ request, body }) => {
      const authUser = getUserFromRequest(request);
      const actorId = userId(request);
      if (!actorId && !authUser) {
        throw new DomainError('UNAUTHENTICATED', 'Authentication required');
      }

      const role =
        authUser?.role ||
        (actorId?.startsWith('staff')
          ? 'staff'
          : actorId?.startsWith('org')
          ? 'organizer'
          : 'attendee');

      const items = Array.isArray(body?.items) ? body.items : [];
      const result = await checkinService.checkInBatch({
        actorRole: role,
        items,
      });

      return { status: 200, body: result };
    });
  }

  return router;
}
