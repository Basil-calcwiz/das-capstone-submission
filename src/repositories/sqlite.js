// Build 5: the same repository as memory.js, stored in SQLite.
// It only reads and writes. Every rule lives in the services (and the
// constraints in src/db/schema.sql).
//
// Every query uses ? placeholders, so a value can never be read as SQL.
// The statements are prepared once, when the repository is created.

import { openDatabase } from '../db/connection.js';

// Rows use snake_case columns; the rest of the app uses camelCase objects.
// Empty optional columns (NULL) are left out, the same as in memory.js.
function withoutNulls(record) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null));
}

const toEvent = (row) =>
  row && {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    startsAt: row.starts_at,
    status: row.status,
  };

const toTier = (row) =>
  row && {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
  };

const toUser = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: row.created_at,
  });

const toBooking = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    quantity: row.quantity,
    amountCents: row.amount_cents,
    status: row.status,
    chargeId: row.charge_id,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    checkedInAt: row.checked_in_at,
  });

const toWaitlist = (row) =>
  row &&
  withoutNulls({
    id: row.id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    offeredAt: row.offered_at,
    offerExpiresAt: row.offer_expires_at,
    createdAt: row.created_at,
  });

export function createSqliteRepository({ path, db = openDatabase(path) } = {}) {
  const sql = {
    ensureUser: db.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)'),
    insertUser: db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ),
    findUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
    findUserByEmail: db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)'),
    updateUser: db.prepare(
      'UPDATE users SET name = ?, email = ?, password_hash = ?, role = ? WHERE id = ?',
    ),

    insertEvent: db.prepare(
      `INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ),
    findEvent: db.prepare('SELECT * FROM events WHERE id = ?'),
    updateEvent: db.prepare(
      `UPDATE events SET title = ?, city = ?, venue = ?, starts_at = ?, status = ?
       WHERE id = ?`,
    ),
    listEvents: db.prepare('SELECT * FROM events ORDER BY rowid'),
    listEventsByOrganizer: db.prepare('SELECT * FROM events WHERE organizer_id = ? ORDER BY rowid DESC'),

    insertTier: db.prepare(
      `INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ),
    findTier: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    updateTier: db.prepare(
      'UPDATE ticket_tiers SET name = ?, price_cents = ?, capacity = ?, sold = ? WHERE id = ?',
    ),
    listTiersForEvent: db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid'),

    // THE OVERSELLING FIX. Checking for room and taking the seats happen in one
    // statement, so SQLite does both or neither. If two requests race for the
    // last seat, the second one finds `sold + ? <= capacity` is false and
    // changes no row.
    reserveSeats: db.prepare(
      'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
    ),
    releaseSeats: db.prepare('UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?'),

    insertBooking: db.prepare(
      `INSERT INTO bookings (id, reference, user_id, event_id, tier_id, quantity, amount_cents,
                             status, charge_id, created_at, paid_at, cancelled_at, checked_in_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    listBookingsForUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY rowid DESC'),
    listBookingsForEvent: db.prepare('SELECT * FROM bookings WHERE event_id = ? ORDER BY rowid DESC'),
    updateBooking: db.prepare(
      `UPDATE bookings SET status = ?, charge_id = ?, paid_at = ?, cancelled_at = ?, checked_in_at = ?
       WHERE reference = ?`,
    ),
    checkInBooking: db.prepare(
      `UPDATE bookings SET status = 'checked_in', checked_in_at = ?
       WHERE reference = ? AND status = 'paid'`,
    ),
    transitionBookingStatus: db.prepare(
      `UPDATE bookings SET status = ?, cancelled_at = coalesce(?, cancelled_at)
       WHERE reference = ? AND status = ?`,
    ),
    listExpiredPendingBookings: db.prepare(
      `SELECT * FROM bookings WHERE status = 'pending' AND created_at < ?`,
    ),

    insertWaitlist: db.prepare(
      `INSERT INTO waitlist (id, tier_id, user_id, quantity, status, offered_at, offer_expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    findWaitlistEntry: db.prepare('SELECT * FROM waitlist WHERE id = ?'),
    findWaitlistByTierAndUser: db.prepare(
      `SELECT * FROM waitlist WHERE tier_id = ? AND user_id = ? AND status IN ('waiting', 'offered')`,
    ),
    findNextInWaitlist: db.prepare(
      `SELECT * FROM waitlist WHERE tier_id = ? AND status = 'waiting' ORDER BY rowid ASC LIMIT 1`,
    ),
    updateWaitlist: db.prepare(
      `UPDATE waitlist SET status = ?, offered_at = ?, offer_expires_at = ? WHERE id = ?`,
    ),
    listExpiredWaitlistOffers: db.prepare(
      `SELECT * FROM waitlist WHERE status = 'offered' AND offer_expires_at < ?`,
    ),
    listWaitlistForUser: db.prepare(
      `SELECT * FROM waitlist WHERE user_id = ? AND status IN ('waiting', 'offered') ORDER BY rowid DESC`,
    ),
    listWaitlistForTier: db.prepare(
      `SELECT * FROM waitlist WHERE tier_id = ? AND status IN ('waiting', 'offered') ORDER BY rowid ASC`,
    ),
    assignStaffToEvent: db.prepare(
      `INSERT OR IGNORE INTO staff_assignments (event_id, staff_id, assigned_at) VALUES (?, ?, ?)`,
    ),
    isStaffAssignedToEvent: db.prepare(
      `SELECT 1 AS assigned FROM staff_assignments WHERE event_id = ? AND staff_id = ?`,
    ),
    listAssignedEventsForStaff: db.prepare(
      `SELECT e.* FROM events e
       INNER JOIN staff_assignments sa ON sa.event_id = e.id
       WHERE sa.staff_id = ?
       ORDER BY e.starts_at ASC`,
    ),
  };

  const findUser = (id) => toUser(sql.findUserById.get(id));
  const findEvent = (id) => toEvent(sql.findEvent.get(id));
  const findTier = (id) => toTier(sql.findTier.get(id));
  const findBooking = (reference) => toBooking(sql.findBookingByReference.get(reference));
  const findWaitlist = (id) => toWaitlist(sql.findWaitlistEntry.get(id));

  return {
    async insertUser(user) {
      sql.insertUser.run(
        user.id,
        user.name ?? null,
        user.email ?? null,
        user.passwordHash ?? null,
        user.role ?? null,
        user.createdAt ?? new Date().toISOString(),
      );
      return findUser(user.id);
    },
    async findUserById(id) {
      return findUser(id);
    },
    async findUserByEmail(email) {
      if (!email) return undefined;
      return toUser(sql.findUserByEmail.get(email));
    },
    async updateUser(user) {
      sql.updateUser.run(
        user.name ?? null,
        user.email ?? null,
        user.passwordHash ?? null,
        user.role ?? null,
        user.id,
      );
      return findUser(user.id);
    },
    async insertEvent(event) {
      sql.ensureUser.run(event.organizerId);
      sql.insertEvent.run(
        event.id,
        event.organizerId,
        event.title,
        event.city,
        event.venue,
        event.startsAt,
        event.status,
      );
      return findEvent(event.id);
    },
    async findEvent(id) {
      return findEvent(id);
    },
    async updateEvent(event) {
      sql.updateEvent.run(event.title, event.city, event.venue, event.startsAt, event.status, event.id);
      return findEvent(event.id);
    },
    async listEvents() {
      return sql.listEvents.all().map(toEvent);
    },
    async listEventsByOrganizer(organizerId) {
      return sql.listEventsByOrganizer.all(organizerId).map(toEvent);
    },

    async insertTier(tier) {
      sql.insertTier.run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold);
      return findTier(tier.id);
    },
    async findTier(id) {
      return findTier(id);
    },
    async updateTier(tier) {
      sql.updateTier.run(tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id);
      return findTier(tier.id);
    },
    async listTiersForEvent(eventId) {
      return sql.listTiersForEvent.all(eventId).map(toTier);
    },

    // true if the seats were taken, false if there was not enough room.
    async reserveSeats(tierId, quantity) {
      return sql.reserveSeats.run(quantity, tierId, quantity).changes === 1;
    },
    // true if the seats were given back.
    async releaseSeats(tierId, quantity) {
      return sql.releaseSeats.run(quantity, tierId, quantity).changes === 1;
    },

    async insertBooking(booking) {
      sql.ensureUser.run(booking.userId);
      sql.insertBooking.run(
        booking.id,
        booking.reference,
        booking.userId,
        booking.eventId,
        booking.tierId,
        booking.quantity,
        booking.amountCents,
        booking.status,
        booking.chargeId ?? null,
        booking.createdAt,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.checkedInAt ?? null,
      );
      return findBooking(booking.reference);
    },
    async findBookingByReference(reference) {
      return findBooking(reference);
    },
    async listBookingsForUser(userId) {
      return sql.listBookingsForUser.all(userId).map(toBooking);
    },
    async listBookingsForEvent(eventId) {
      return sql.listBookingsForEvent.all(eventId).map(toBooking);
    },
    async updateBooking(booking) {
      sql.updateBooking.run(
        booking.status,
        booking.chargeId ?? null,
        booking.paidAt ?? null,
        booking.cancelledAt ?? null,
        booking.checkedInAt ?? null,
        booking.reference,
      );
      return findBooking(booking.reference);
    },
    async checkInBooking(reference, checkedInAt) {
      return sql.checkInBooking.run(checkedInAt, reference).changes === 1;
    },
    async transitionBookingStatus(reference, fromStatuses, toStatus, updates = {}) {
      const allowed = Array.isArray(fromStatuses) ? fromStatuses : [fromStatuses];
      for (const fromStatus of allowed) {
        const res = sql.transitionBookingStatus.run(
          toStatus,
          updates.cancelledAt ?? null,
          reference,
          fromStatus,
        );
        if (res.changes === 1) return true;
      }
      return false;
    },
    async listExpiredPendingBookings(cutoffIso) {
      return sql.listExpiredPendingBookings.all(cutoffIso).map(toBooking);
    },

    // --- WAITLIST METHODS ---
    async insertWaitlist(entry) {
      sql.ensureUser.run(entry.userId);
      try {
        sql.insertWaitlist.run(
          entry.id,
          entry.tierId,
          entry.userId,
          entry.quantity,
          entry.status,
          entry.offeredAt ?? null,
          entry.offerExpiresAt ?? null,
          entry.createdAt,
        );
      } catch (err) {
        if (err.message?.includes('UNIQUE') || err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          const customErr = new Error('ALREADY_ON_WAITLIST');
          customErr.code = 'ALREADY_ON_WAITLIST';
          throw customErr;
        }
        throw err;
      }
      return findWaitlist(entry.id);
    },
    async findWaitlistEntry(id) {
      return findWaitlist(id);
    },
    async findWaitlistByTierAndUser(tierId, userId) {
      return toWaitlist(sql.findWaitlistByTierAndUser.get(tierId, userId));
    },
    async findNextInWaitlist(tierId) {
      return toWaitlist(sql.findNextInWaitlist.get(tierId));
    },
    async updateWaitlist(entry) {
      sql.updateWaitlist.run(
        entry.status,
        entry.offeredAt ?? null,
        entry.offerExpiresAt ?? null,
        entry.id,
      );
      return findWaitlist(entry.id);
    },
    async listExpiredWaitlistOffers(nowIso) {
      return sql.listExpiredWaitlistOffers.all(nowIso).map(toWaitlist);
    },
    async listWaitlistForUser(userId) {
      return sql.listWaitlistForUser.all(userId).map(toWaitlist);
    },
    async listWaitlistForTier(tierId) {
      return sql.listWaitlistForTier.all(tierId).map(toWaitlist);
    },

    // --- STAFF ASSIGNMENT METHODS ---
    async assignStaffToEvent(eventId, staffId) {
      sql.ensureUser.run(staffId);
      sql.assignStaffToEvent.run(eventId, staffId, new Date().toISOString());
      return { eventId, staffId };
    },
    async isStaffAssignedToEvent(eventId, staffId) {
      return Boolean(sql.isStaffAssignedToEvent.get(eventId, staffId));
    },
    async listAssignedEventsForStaff(staffId) {
      return sql.listAssignedEventsForStaff.all(staffId).map(toEvent);
    },

    close() {
      if (db.isOpen) db.close();
    },
  };
}
