// The API seam. Pages call only these functions and never call fetch directly.

import { getToken } from './session.js';

function apiError(status, code, message, details) {
  return Object.assign(new Error(message), { status, code, details });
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
    throw apiError(response.status, code, message, data?.error?.details);
  }

  return data;
}

export async function getMeta() {
  return await request('/api/meta');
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

export async function listMyWaitlist() {
  return await request('/api/waitlist');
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

export async function listStaffEvents() {
  return await request('/api/staff/events');
}

// --- ORGANIZER OPERATIONS ---

export async function listOrganizerEvents() {
  return await request('/api/organizer/events');
}

export async function createEvent({ title, city, venue = '', startsAt }) {
  return await request('/api/events', {
    method: 'POST',
    body: { title, city, venue, startsAt },
  });
}

export async function updateEvent(eventId, patch) {
  return await request(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: patch,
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

export async function listEventBookings(eventId) {
  return await request(`/api/events/${encodeURIComponent(eventId)}/bookings`);
}

export async function assignStaff(eventId, { email, staffId }) {
  return await request(`/api/events/${encodeURIComponent(eventId)}/staff`, {
    method: 'POST',
    body: { email, staffId },
  });
}
