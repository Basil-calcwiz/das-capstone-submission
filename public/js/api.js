// The API seam. Pages call only these functions and never call fetch directly.
// In Build 7, this file connects to the real REST API with Authorization Bearer tokens.

import { getToken } from './session.js';

function apiError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

async function request(path, { method = 'GET', body, query } = {}) {
  let url = path;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params.append(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }

  const headers = { 'content-type': 'application/json' };
  const token = getToken();
  if (token) {
    headers['authorization'] = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw apiError(0, 'NETWORK_ERROR', `Network error: ${err.message}`);
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const code = data?.error?.code || 'ERROR';
    const message = data?.error?.message || response.statusText || 'An error occurred';
    throw apiError(response.status, code, message);
  }

  return data;
}

// GET /api/events -> { events: [...] }
export async function listEvents({ q = '', city = '', maxPriceCents, onlyAvailable = false, sort = 'date' } = {}) {
  const query = {
    q,
    city,
    maxPriceCents,
    onlyAvailable: onlyAvailable ? 'true' : undefined,
    sort,
  };
  return await request('/api/events', { query });
}

// GET /api/events/:id -> the event with its tiers
export async function getEvent(id) {
  return await request(`/api/events/${encodeURIComponent(id)}`);
}

// POST /api/bookings -> a pending booking
export async function createBooking({ tierId, quantity }) {
  return await request('/api/bookings', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

// POST /api/bookings/:reference/pay
export async function pay(reference, paymentToken) {
  return await request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken: paymentToken || 'tok_success' },
  });
}

// POST /api/bookings/:reference/cancel
export async function cancelBooking(reference) {
  return await request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
  });
}

// GET /api/bookings -> list of bookings for the current logged-in user
export async function listMyBookings() {
  return await request('/api/bookings');
}

// --- BUILD 7 AUTHENTICATION CALLS ---

export async function signup({ email, password, role = 'attendee', name = '' }) {
  return await request('/api/auth/signup', {
    method: 'POST',
    body: { email, password, role, name },
  });
}

export async function login({ email, password }) {
  return await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function me() {
  return await request('/api/auth/me');
}

// --- BUILD 8 WAITLIST CALLS ---

export async function joinWaitlist({ tierId, quantity = 1 }) {
  return await request('/api/waitlist', {
    method: 'POST',
    body: { tierId, quantity },
  });
}

export async function acceptWaitlistOffer(waitlistId) {
  return await request(`/api/waitlist/${encodeURIComponent(waitlistId)}/accept`, {
    method: 'POST',
  });
}

export async function getWaitlistStatus(tierId) {
  return await request('/api/waitlist', {
    query: { tierId },
  });
}

// --- BUILD 9 CHECK-IN & TICKET TOKEN CALLS ---

export async function getTicketToken(reference) {
  return await request(`/api/bookings/${encodeURIComponent(reference)}/token`);
}

export async function checkInTicket({ token, eventId }) {
  return await request('/api/checkin', {
    method: 'POST',
    body: { token, eventId },
  });
}

export async function checkInBatch({ items = [] } = {}) {
  return await request('/api/checkin/batch', {
    method: 'POST',
    body: { items },
  });
}

// --- ORGANIZER OPERATIONS ---

export async function createEvent({ title, city, venue = '', startsAt }) {
  return await request('/api/events', {
    method: 'POST',
    body: { title, city, venue, startsAt },
  });
}

export async function addTier(eventId, { name, priceCents, capacity }) {
  return await request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: { name, priceCents, capacity },
  });
}

export async function publishEvent(eventId) {
  return await request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: 'POST',
  });
}

export async function unpublishEvent(eventId) {
  return await request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: 'POST',
  });
}
