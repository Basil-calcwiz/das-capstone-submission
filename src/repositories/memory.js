// Build 4: a repository that keeps everything in memory.
// It only reads and writes. Every rule lives in the services.
// Build 5 adds src/repositories/sqlite.js with the same async methods. The
// server uses SQLite; this one stays for fast tests and comparison.
//
// Records are copied in and out, so a caller can never change stored data by
// editing an object it was handed. That is how a real database behaves too.

const copy = (record) => (record === undefined ? undefined : structuredClone(record));

export function createMemoryRepository() {
  const users = new Map(); // userId -> user
  const events = new Map(); // eventId -> event
  const tiers = new Map(); // tierId -> tier
  const bookings = new Map(); // reference -> booking  (O(1) lookup by reference)
  const waitlists = new Map(); // waitlistId -> entry
  const staffAssignments = new Map(); // `${eventId}:${staffId}` -> { eventId, staffId }

  return {
    async insertUser(user) {
      if (user.email) {
        for (const existing of users.values()) {
          if (existing.email && existing.email.toLowerCase() === user.email.toLowerCase()) {
            const err = new Error('UNIQUE constraint failed: users.email');
            err.code = 'SQLITE_CONSTRAINT_UNIQUE';
            throw err;
          }
        }
      }
      users.set(user.id, copy(user));
      return copy(user);
    },
    async findUserById(id) {
      return copy(users.get(id));
    },
    async findUserByEmail(email) {
      if (!email) return undefined;
      const lower = email.toLowerCase();
      for (const user of users.values()) {
        if (user.email && user.email.toLowerCase() === lower) {
          return copy(user);
        }
      }
      return undefined;
    },
    async updateUser(user) {
      users.set(user.id, copy(user));
      return copy(user);
    },
    async insertEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async findEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },
    async listEventsByOrganizer(organizerId) {
      return [...events.values()]
        .filter((event) => event.organizerId === organizerId)
        .reverse()
        .map(copy);
    },

    async insertTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async findTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    // The same contract as sqlite.js: check and take the seats in one step.
    // There is no `await` between the check and the change, and JavaScript
    // runs one piece of code at a time, so no other request can get in between.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold < quantity) return false;
      tier.sold -= quantity;
      return true;
    },

    async insertBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async findBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async listBookingsForUser(userId) {
      return [...bookings.values()]
        .filter((booking) => booking.userId === userId)
        .map(copy);
    },
    async listBookingsForEvent(eventId) {
      return [...bookings.values()]
        .filter((booking) => booking.eventId === eventId)
        .reverse()
        .map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async checkInBooking(reference, checkedInAt) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== 'paid') return false;
      booking.status = 'checked_in';
      booking.checkedInAt = checkedInAt;
      return true;
    },
    async transitionBookingStatus(reference, fromStatuses, toStatus, updates = {}) {
      const booking = bookings.get(reference);
      if (!booking) return false;
      const allowed = Array.isArray(fromStatuses) ? fromStatuses : [fromStatuses];
      if (!allowed.includes(booking.status)) return false;
      booking.status = toStatus;
      Object.assign(booking, updates);
      return true;
    },
    async listExpiredPendingBookings(cutoffIso) {
      return [...bookings.values()]
        .filter((b) => b.status === 'pending' && b.createdAt < cutoffIso)
        .map(copy);
    },

    // --- WAITLIST METHODS ---
    async insertWaitlist(entry) {
      for (const existing of waitlists.values()) {
        if (
          existing.tierId === entry.tierId &&
          existing.userId === entry.userId &&
          (existing.status === 'waiting' || existing.status === 'offered')
        ) {
          const err = new Error('ALREADY_ON_WAITLIST');
          err.code = 'ALREADY_ON_WAITLIST';
          throw err;
        }
      }
      waitlists.set(entry.id, copy(entry));
      return copy(entry);
    },
    async findWaitlistEntry(id) {
      return copy(waitlists.get(id));
    },
    async findWaitlistByTierAndUser(tierId, userId) {
      for (const entry of waitlists.values()) {
        if (
          entry.tierId === tierId &&
          entry.userId === userId &&
          (entry.status === 'waiting' || entry.status === 'offered')
        ) {
          return copy(entry);
        }
      }
      return undefined;
    },
    async findNextInWaitlist(tierId) {
      for (const entry of waitlists.values()) {
        if (entry.tierId === tierId && entry.status === 'waiting') {
          return copy(entry);
        }
      }
      return undefined;
    },
    async updateWaitlist(entry) {
      waitlists.set(entry.id, copy(entry));
      return copy(entry);
    },
    async listExpiredWaitlistOffers(nowIso) {
      return [...waitlists.values()]
        .filter((w) => w.status === 'offered' && w.offerExpiresAt && w.offerExpiresAt < nowIso)
        .map(copy);
    },
    async listWaitlistForUser(userId) {
      return [...waitlists.values()]
        .filter((w) => w.userId === userId && (w.status === 'waiting' || w.status === 'offered'))
        .reverse()
        .map(copy);
    },
    async listWaitlistForTier(tierId) {
      return [...waitlists.values()]
        .filter((w) => w.tierId === tierId && (w.status === 'waiting' || w.status === 'offered'))
        .map(copy);
    },

    async assignStaffToEvent(eventId, staffId) {
      staffAssignments.set(`${eventId}:${staffId}`, { eventId, staffId });
      return { eventId, staffId };
    },
    async isStaffAssignedToEvent(eventId, staffId) {
      return staffAssignments.has(`${eventId}:${staffId}`);
    },
    async listAssignedEventsForStaff(staffId) {
      const ids = new Set(
        [...staffAssignments.values()]
          .filter((a) => a.staffId === staffId)
          .map((a) => a.eventId),
      );
      return [...events.values()].filter((e) => ids.has(e.id)).map(copy);
    },

    close() {},
  };
}
