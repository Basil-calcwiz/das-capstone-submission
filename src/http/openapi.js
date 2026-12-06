// The API description in OpenAPI 3.1 format, served at GET /openapi.json.
// public/docs.html turns it into the readable docs at /docs.html.
// When you add or change a route in routes.js, change it here too:
// test/openapi.test.js fails if a documented route does not exist.

const json = (schema) => ({ content: { 'application/json': { schema } } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const errorResponse = (description, codes) => ({
  description: `${description} Possible codes: ${codes.map((code) => `\`${code}\``).join(', ')}.`,
  ...json(ref('Error')),
});

// Calls that require authentication via signed HS256 Bearer JWT.
const asUser = [{ BearerAuth: [] }];
const anyone = [];
const eventIdParam = { name: 'id', in: 'path', required: true, description: 'Event id', schema: { type: 'string' } };
const referenceParam = {
  name: 'reference',
  in: 'path',
  required: true,
  description: 'Booking reference, for example `A4WMMBBT`',
  schema: { type: 'string' },
};

const errors = {
  validation: errorResponse('The input is missing or wrong.', ['VALIDATION', 'INVALID_JSON']),
  unauthenticated: errorResponse('Missing, invalid, or expired Bearer token.', ['UNAUTHENTICATED']),
  forbidden: errorResponse('You are not the owner.', ['FORBIDDEN']),
  notFound: errorResponse('It does not exist (or is a draft you cannot see).', ['NOT_FOUND']),
};

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'PulseTix — Event Ticketing API',
    version: '1.0.0',
    description: [
      'Complete Event Ticketing & Booking API (Builds 1–9): Auth & RBAC, Events & Tiers, Atomic SQLite Seat Booking, Nigerian Mock Payments, Refund Policy, FIFO Waitlist, and HMAC-SHA256 QR Door Check-in.',
      '',
      '**Authentication:** Sign up or log in via `/api/auth/login` to receive a signed HS256 Bearer JWT (`Authorization: Bearer <token>`).',
      '',
      '**Money** is always a whole integer in the smallest unit (kobo/cents): `500000` is ₦5,000.',
      '',
      '**Errors** always have the same shape: `{ "error": { "code": "SOLD_OUT", "message": "..." } }`.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'This server' }],
  tags: [
    { name: 'Auth', description: 'Sign up, login, and profile endpoints.' },
    { name: 'Events', description: 'Organizers create, edit, publish, assign staff, and inspect own-event bookings. Anyone can search published events.' },
    { name: 'Bookings', description: 'Attendees book, pay, cancel with refund policy, and retrieve signed QR ticket tokens.' },
    { name: 'Waitlist', description: 'FIFO waitlist for sold-out tiers with timed 10-minute seat offers.' },
    { name: 'Check-in', description: 'Door staff & organizers verify HMAC-SHA256 QR tickets with atomic single-entry guarantees.' },
    { name: 'System' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Health check',
        operationId: 'health',
        security: anyone,
        responses: { 200: { description: 'The server is up.', ...json({ type: 'object', properties: { status: { const: 'ok' } } }) } },
      },
    },
    '/api/meta': {
      get: {
        tags: ['System'],
        summary: 'Runtime metadata (demo mode flag)',
        operationId: 'meta',
        security: anyone,
        responses: { 200: { description: 'Runtime flags.', ...json({ type: 'object', properties: { demoMode: { type: 'boolean' } } }) } },
      },
    },
    '/api/auth/signup': {
      post: {
        tags: ['Auth'],
        summary: 'Create an account (S01)',
        operationId: 'signup',
        security: anyone,
        requestBody: { required: true, ...json(ref('SignupRequest')) },
        responses: {
          201: { description: 'Account created and signed token returned.', ...json(ref('AuthResponse')) },
          400: errors.validation,
          409: errorResponse('Email is already registered.', ['EMAIL_TAKEN']),
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Log in (S01)',
        operationId: 'login',
        security: anyone,
        requestBody: { required: true, ...json(ref('LoginRequest')) },
        responses: {
          200: { description: 'Signed token returned.', ...json(ref('AuthResponse')) },
          400: errorResponse('Invalid credentials.', ['INVALID_CREDENTIALS']),
          429: errorResponse('Rate limited.', ['RATE_LIMITED']),
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Current authenticated user',
        operationId: 'me',
        security: asUser,
        responses: {
          200: { description: 'User profile.', ...json(ref('User')) },
          401: errors.unauthenticated,
        },
      },
    },
    '/api/organizer/events': {
      get: {
        tags: ['Events'],
        summary: 'List events owned by the authenticated organizer',
        operationId: 'listOrganizerEvents',
        security: asUser,
        responses: {
          200: { description: 'Organizer events with stats.', ...json({ type: 'object', properties: { events: { type: 'array', items: ref('EventDetail') } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/staff/events': {
      get: {
        tags: ['Check-in'],
        summary: 'List events assigned to the authenticated door staff',
        operationId: 'listStaffEvents',
        security: asUser,
        responses: {
          200: { description: 'Assigned events.', ...json({ type: 'object', properties: { events: { type: 'array', items: ref('EventDetail') } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
    '/api/events': {
      post: {
        tags: ['Events'],
        summary: 'Create an event',
        description: 'Creates a **draft** event owned by the caller. Drafts are not on the public list. (S02)',
        operationId: 'createEvent',
        security: asUser,
        requestBody: { required: true, ...json(ref('NewEvent')) },
        responses: {
          201: { description: 'The new draft event.', ...json(ref('EventDetail')) },
          400: errors.validation,
          401: errors.unauthenticated,
        },
      },
      get: {
        tags: ['Events'],
        summary: 'Search published events',
        description: 'Search, filter and sort **published** events. Every parameter is optional. (S05)',
        operationId: 'searchEvents',
        security: anyone,
        parameters: [
          { name: 'q', in: 'query', description: 'Text in the title or venue, ignoring case.', schema: { type: 'string' } },
          { name: 'city', in: 'query', description: 'Exact city, ignoring case.', schema: { type: 'string' }, example: 'lagos' },
          { name: 'from', in: 'query', description: 'Earliest start, inclusive.', schema: { type: 'string', format: 'date' } },
          {
            name: 'to',
            in: 'query',
            description: 'Latest start, inclusive. A date-only value includes the whole day.',
            schema: { type: 'string', format: 'date' },
          },
          {
            name: 'maxPriceCents',
            in: 'query',
            description: 'Cheapest tier must cost at most this. Events with no tiers are left out.',
            schema: { type: 'integer', minimum: 0 },
          },
          { name: 'onlyAvailable', in: 'query', description: 'Only events with seats left.', schema: { type: 'boolean' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['date', 'price', 'availability'], default: 'date' } },
        ],
        responses: {
          200: {
            description: 'Matching events. Ties are broken by title, then id.',
            ...json({ type: 'object', properties: { events: { type: 'array', items: ref('EventSummary') } } }),
          },
          400: errors.validation,
        },
      },
    },
    '/api/events/{id}': {
      get: {
        tags: ['Events'],
        summary: 'View an event',
        description: 'A published event, or your own draft. Includes each tier with its seats left.',
        operationId: 'getEvent',
        security: [{}, { BearerAuth: [] }],
        parameters: [eventIdParam],
        responses: { 200: { description: 'The event and its tiers.', ...json(ref('EventDetail')) }, 404: errors.notFound },
      },
      patch: {
        tags: ['Events'],
        summary: 'Edit an event',
        description: 'Only the owning organizer can edit title, city, venue or future startsAt.',
        operationId: 'updateEvent',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: { required: true, ...json(ref('NewEvent')) },
        responses: {
          200: { description: 'The updated event.', ...json(ref('EventDetail')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/events/{id}/tiers': {
      post: {
        tags: ['Events'],
        summary: 'Add a ticket tier',
        description: 'Only the organizer of the event can add tiers. (S03)',
        operationId: 'addTier',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: { required: true, ...json(ref('NewTier')) },
        responses: {
          201: { description: 'The new tier, with 0 sold.', ...json(ref('Tier')) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/events/{id}/publish': {
      post: {
        tags: ['Events'],
        summary: 'Publish an event',
        description: 'Puts the event on the public list. It needs at least one tier. (S04)',
        operationId: 'publishEvent',
        security: asUser,
        parameters: [eventIdParam],
        responses: {
          200: { description: 'The published event.', ...json(ref('EventDetail')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The event has no tiers.', ['INVALID_STATE']),
        },
      },
    },
    '/api/events/{id}/unpublish': {
      post: {
        tags: ['Events'],
        summary: 'Unpublish an event',
        description: 'Takes the event off the public list and makes it a draft again. (S04)',
        operationId: 'unpublishEvent',
        security: asUser,
        parameters: [eventIdParam],
        responses: {
          200: { description: 'The event, now a draft.', ...json(ref('EventDetail')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/bookings': {
      get: {
        tags: ['Bookings'],
        summary: 'List authenticated user bookings (S13)',
        operationId: 'listMyBookings',
        security: asUser,
        responses: {
          200: { description: 'Caller bookings.', ...json({ type: 'object', properties: { bookings: { type: 'array', items: ref('Booking') } } }) },
          401: errors.unauthenticated,
        },
      },
      post: {
        tags: ['Bookings'],
        summary: 'Book tickets',
        description: 'Holds seats in a tier of a published event. The booking starts as `pending`. (S06)',
        operationId: 'book',
        security: asUser,
        requestBody: { required: true, ...json(ref('NewBooking')) },
        responses: {
          201: { description: 'The pending booking.', ...json(ref('Booking')) },
          400: errors.validation,
          401: errors.unauthenticated,
          404: errors.notFound,
          409: errorResponse('Not enough seats left, or the event is not published.', ['SOLD_OUT', 'INVALID_STATE']),
        },
      },
    },
    '/api/bookings/{reference}': {
      get: {
        tags: ['Bookings'],
        summary: 'View a booking',
        operationId: 'getBooking',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The booking.', ...json(ref('Booking')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/bookings/{reference}/pay': {
      post: {
        tags: ['Bookings'],
        summary: 'Pay for a booking (sandbox simulation)',
        description: [
          'Pays a `pending` booking with a simulated payment token. No raw card numbers or CVVs are ever sent. (S07)',
          '',
          '- `tok_success`, `tok_verve_success`, `tok_bank_transfer`, `tok_ussd_success` succeed.',
          '- `tok_declined` / `tok_verve_declined` return `402 PAYMENT_DECLINED` while keeping the booking pending so the attendee can retry.',
          '',
          'Paying an expired hold returns `409 BOOKING_EXPIRED`. Paying a paid or cancelled booking returns `409 INVALID_TRANSITION`.',
        ].join('\n'),
        operationId: 'pay',
        security: asUser,
        parameters: [referenceParam],
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['paymentToken'],
            properties: {
              paymentToken: {
                type: 'string',
                enum: ['tok_success', 'tok_verve_success', 'tok_bank_transfer', 'tok_ussd_success', 'tok_declined', 'tok_verve_declined'],
              },
            },
          }),
        },
        responses: {
          200: { description: 'The booking, now paid.', ...json(ref('Booking')) },
          400: errors.validation,
          401: errors.unauthenticated,
          402: errorResponse('The simulated payment was declined.', ['PAYMENT_DECLINED']),
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking hold expired or is already paid/cancelled.', ['BOOKING_EXPIRED', 'INVALID_TRANSITION']),
        },
      },
    },
    '/api/bookings/{reference}/cancel': {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel a booking & apply refund policy (S09)',
        description: 'Cancels a `pending` booking or refunds a `paid` booking based on time to event (>=7d 100%, >=2d 50%, <2d 0%) and releases seats atomically once.',
        operationId: 'cancel',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'The booking, now cancelled or refunded.', ...json(ref('Booking')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('The booking is already cancelled/refunded or the event has started.', ['INVALID_STATE', 'INVALID_TRANSITION', 'EVENT_STARTED']),
        },
      },
    },
    '/api/events/{id}/bookings': {
      get: {
        tags: ['Events'],
        summary: 'List bookings for an organizer-owned event',
        operationId: 'listEventBookings',
        security: asUser,
        parameters: [eventIdParam],
        responses: {
          200: { description: 'Bookings for this event.', ...json({ type: 'object', properties: { bookings: { type: 'array', items: ref('Booking') } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/events/{id}/staff': {
      post: {
        tags: ['Events'],
        summary: 'Assign a staff user to scan tickets for an event',
        operationId: 'assignStaff',
        security: asUser,
        parameters: [eventIdParam],
        requestBody: { required: true, ...json({ type: 'object', properties: { email: { type: 'string' }, staffId: { type: 'string' } } }) },
        responses: {
          201: { description: 'Staff assigned.', ...json({ type: 'object', properties: { eventId: { type: 'string' }, staffId: { type: 'string' } } }) },
          400: errors.validation,
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
        },
      },
    },
    '/api/bookings/{reference}/token': {
      get: {
        tags: ['Bookings'],
        summary: 'Get HMAC-SHA256 signed QR ticket token (S14)',
        operationId: 'getTicketToken',
        security: asUser,
        parameters: [referenceParam],
        responses: {
          200: { description: 'Signed ticket token.', ...json({ type: 'object', properties: { token: { type: 'string' }, reference: { type: 'string' } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          404: errors.notFound,
          409: errorResponse('Booking is not paid.', ['INVALID_STATE']),
        },
      },
    },
    '/api/waitlist': {
      get: {
        tags: ['Waitlist'],
        summary: 'Get caller waitlist entries or tier status (S11)',
        operationId: 'getWaitlist',
        security: asUser,
        responses: {
          200: { description: 'Waitlist status or entries.', ...json({ type: 'object' }) },
          401: errors.unauthenticated,
        },
      },
      post: {
        tags: ['Waitlist'],
        summary: 'Join waitlist for a sold-out tier (S11)',
        operationId: 'joinWaitlist',
        security: asUser,
        requestBody: { required: true, ...json({ type: 'object', required: ['tierId'], properties: { tierId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10 } } }) },
        responses: {
          201: { description: 'Added to waitlist.', ...json(ref('WaitlistEntry')) },
          400: errorResponse('Tier is not sold out.', ['NOT_SOLD_OUT', 'VALIDATION']),
          401: errors.unauthenticated,
          409: errorResponse('Already on waitlist.', ['ALREADY_ON_WAITLIST']),
        },
      },
    },
    '/api/waitlist/{id}/accept': {
      post: {
        tags: ['Waitlist'],
        summary: 'Accept a timed waitlist seat offer (S12)',
        operationId: 'acceptWaitlistOffer',
        security: asUser,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Offer accepted.', ...json(ref('WaitlistEntry')) },
          401: errors.unauthenticated,
          403: errors.forbidden,
          409: errorResponse('Offer expired or invalid state.', ['OFFER_EXPIRED', 'INVALID_STATE']),
        },
      },
    },
    '/api/checkin': {
      post: {
        tags: ['Check-in'],
        summary: 'Verify and atomically check in a signed QR ticket (S14, S15)',
        operationId: 'checkIn',
        security: asUser,
        requestBody: { required: true, ...json({ type: 'object', required: ['token'], properties: { token: { type: 'string' }, eventId: { type: 'string' } } }) },
        responses: {
          200: { description: 'Ticket admitted.', ...json({ type: 'object', properties: { status: { const: 'checked_in' }, reference: { type: 'string' }, checkedInAt: { type: 'string', format: 'date-time' } } }) },
          400: errorResponse('Forged or invalid token.', ['INVALID_TOKEN', 'VALIDATION']),
          401: errors.unauthenticated,
          403: errors.forbidden,
          409: errorResponse('Duplicate scan or invalid booking status.', ['DUPLICATE_SCAN', 'INVALID_STATE']),
          429: errorResponse('Rate limited.', ['RATE_LIMITED']),
        },
      },
    },
    '/api/checkin/batch': {
      post: {
        tags: ['Check-in'],
        summary: 'Sync offline-buffered venue door scans',
        operationId: 'checkInBatch',
        security: asUser,
        requestBody: { required: true, ...json({ type: 'object', required: ['items'], properties: { items: { type: 'array', items: { type: 'object' } } } }) },
        responses: {
          200: { description: 'Batch sync summary.', ...json({ type: 'object', properties: { processed: { type: 'integer' }, successful: { type: 'array' }, failed: { type: 'array' } } }) },
          401: errors.unauthenticated,
          403: errors.forbidden,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Signed HS256 JWT returned by POST /api/auth/login or POST /api/auth/signup.',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', example: 'SOLD_OUT' },
              message: { type: 'string', example: 'Only 1 ticket(s) left in General' },
            },
          },
        },
      },
      NewEvent: {
        type: 'object',
        required: ['title', 'city', 'startsAt'],
        properties: {
          title: { type: 'string', example: 'Lagos Tech Meetup' },
          city: { type: 'string', example: 'Lagos' },
          venue: { type: 'string', example: 'Landmark Centre' },
          startsAt: { type: 'string', format: 'date-time', example: '2026-12-05T17:00:00Z' },
        },
      },
      EventSummary: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          city: { type: 'string' },
          venue: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
          status: { type: 'string', enum: ['draft', 'published'] },
          tierCount: { type: 'integer' },
          minPriceCents: { type: ['integer', 'null'], description: 'Price of the cheapest tier, or null with no tiers.' },
          seatsLeft: { type: 'integer', description: 'Seats left across all tiers.' },
        },
      },
      EventDetail: {
        allOf: [
          ref('EventSummary'),
          {
            type: 'object',
            properties: { organizerId: { type: 'string' }, tiers: { type: 'array', items: ref('Tier') } },
          },
        ],
      },
      NewTier: {
        type: 'object',
        required: ['name', 'priceCents', 'capacity'],
        properties: {
          name: { type: 'string', example: 'General' },
          priceCents: { type: 'integer', minimum: 0, example: 500000 },
          capacity: { type: 'integer', minimum: 1, example: 100 },
        },
      },
      Tier: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          eventId: { type: 'string' },
          name: { type: 'string' },
          priceCents: { type: 'integer' },
          capacity: { type: 'integer' },
          sold: { type: 'integer' },
          seatsLeft: { type: 'integer' },
        },
      },
      NewBooking: {
        type: 'object',
        required: ['tierId', 'quantity'],
        properties: { tierId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10, example: 2 } },
      },
      Booking: {
        type: 'object',
        properties: {
          reference: { type: 'string', example: 'A4WMMBBT' },
          eventId: { type: 'string' },
          tierId: { type: 'string' },
          quantity: { type: 'integer' },
          amountCents: { type: 'integer', description: 'Tier price times quantity.' },
          status: { type: 'string', enum: ['pending', 'paid', 'cancelled', 'refunded', 'checked_in'] },
          createdAt: { type: 'string', format: 'date-time' },
          paidAt: { type: 'string', format: 'date-time' },
          cancelledAt: { type: 'string', format: 'date-time' },
          checkedInAt: { type: 'string', format: 'date-time' },
          holdUntil: { type: 'string', format: 'date-time' },
        },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'] },
        },
      },
      SignupRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          role: { type: 'string', enum: ['attendee', 'organizer', 'staff'], default: 'attendee' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      AuthResponse: {
        type: 'object',
        properties: {
          user: ref('User'),
          token: { type: 'string' },
        },
      },
      WaitlistEntry: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          tierId: { type: 'string' },
          quantity: { type: 'integer' },
          status: { type: 'string', enum: ['waiting', 'offered', 'accepted', 'expired'] },
          offerExpiresAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
};
