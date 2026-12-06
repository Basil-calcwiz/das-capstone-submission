// Event rules for the API: create, add tiers, publish, unpublish, search.
// The repository is passed in, so tests (and Build 5) can give it a different one.

import { DomainError } from '../domain/errors.js';
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';
import { newId } from '../domain/ids.js';
import { requireDate, requireText, requireWholeNumber } from '../domain/validation.js';

export function requireActor(actorId) {
  if (typeof actorId !== 'string' || actorId.trim() === '') {
    throw new DomainError('UNAUTHENTICATED', 'Say who you are with the x-user-id header');
  }
  return actorId.trim();
}

function requireObject(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return input;
}

export function createEventService({ repository, now = () => new Date() }) {
  async function getEvent(eventId) {
    const event = await repository.findEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return event;
  }

  async function getOwnEvent(actorId, eventId) {
    const event = await getEvent(eventId);
    if (event.organizerId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the organizer of this event can change it');
    }
    return event;
  }

  async function withTiers(event) {
    const tiers = await repository.listTiersForEvent(event.id);
    return {
      ...summarizeEvent(event, tiers),
      organizerId: event.organizerId,
      tiers: tiers.map((tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold })),
    };
  }

  return {
    async createEvent(actorId, input) {
      const organizerId = requireActor(actorId);
      const { title, city, venue, startsAt } = requireObject(input);
      const event = {
        id: newId(),
        organizerId,
        title: requireText(title, 'title'),
        city: requireText(city, 'city'),
        venue: venue === undefined ? '' : String(venue).trim(),
        startsAt: requireDate(startsAt, 'startsAt'),
        status: 'draft',
      };
      return withTiers(await repository.insertEvent(event));
    },

    async addTier(actorId, eventId, input) {
      const organizerId = requireActor(actorId);
      const { name, priceCents, capacity } = requireObject(input);
      await getOwnEvent(organizerId, eventId);
      const tier = {
        id: newId(),
        eventId,
        name: requireText(name, 'name'),
        // Money is ALWAYS whole cents.
        priceCents: requireWholeNumber(priceCents, 'priceCents', 0),
        capacity: requireWholeNumber(capacity, 'capacity', 1),
        sold: 0,
      };
      const saved = await repository.insertTier(tier);
      return { ...saved, seatsLeft: saved.capacity - saved.sold };
    },

    async publishEvent(actorId, eventId) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      const tiers = await repository.listTiersForEvent(eventId);
      if (tiers.length === 0) {
        throw new DomainError('INVALID_STATE', 'Add at least one ticket tier before publishing');
      }
      return withTiers(await repository.updateEvent({ ...event, status: 'published' }));
    },

    async unpublishEvent(actorId, eventId) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      return withTiers(await repository.updateEvent({ ...event, status: 'draft' }));
    },

    async updateEvent(actorId, eventId, input) {
      const event = await getOwnEvent(requireActor(actorId), eventId);
      const patch = requireObject(input);

      const nextTitle = patch.title !== undefined ? requireText(patch.title, 'title') : event.title;
      const nextCity = patch.city !== undefined ? requireText(patch.city, 'city') : event.city;
      const nextVenue = patch.venue !== undefined ? String(patch.venue).trim() : event.venue;

      let nextStartsAt = event.startsAt;
      if (patch.startsAt !== undefined) {
        const parsedIso = requireDate(patch.startsAt, 'startsAt');
        if (new Date(parsedIso).getTime() <= now().getTime()) {
          throw new DomainError('VALIDATION', 'Event start time cannot be moved into the past');
        }
        nextStartsAt = parsedIso;
      }

      return withTiers(
        await repository.updateEvent({
          ...event,
          title: nextTitle,
          city: nextCity,
          venue: nextVenue,
          startsAt: nextStartsAt,
        }),
      );
    },

    async listOrganizerEvents(actorId) {
      const organizerId = requireActor(actorId);
      const events = await repository.listEventsByOrganizer(organizerId);
      return Promise.all(
        events.map(async (event) => {
          const detail = await withTiers(event);
          const bookings = await repository.listBookingsForEvent(event.id);
          const activePaid = bookings.filter((b) => b.status === 'paid' || b.status === 'checked_in');
          const revenueCents = activePaid.reduce((sum, b) => sum + b.amountCents, 0);
          const checkedInTickets = bookings
            .filter((b) => b.status === 'checked_in')
            .reduce((sum, b) => sum + b.quantity, 0);
          return {
            ...detail,
            stats: {
              bookingCount: bookings.length,
              paidBookingCount: activePaid.length,
              revenueCents,
              checkedInTickets,
            },
          };
        }),
      );
    },

    async listEventBookings(actorId, eventId) {
      await getOwnEvent(requireActor(actorId), eventId);
      const tiers = await repository.listTiersForEvent(eventId);
      const tierById = new Map(tiers.map((t) => [t.id, t]));
      const bookings = await repository.listBookingsForEvent(eventId);
      return bookings.map((b) => ({
        reference: b.reference,
        eventId: b.eventId,
        tierId: b.tierId,
        tierName: tierById.get(b.tierId)?.name || 'Ticket',
        quantity: b.quantity,
        amountCents: b.amountCents,
        status: b.status,
        createdAt: b.createdAt,
        paidAt: b.paidAt,
        cancelledAt: b.cancelledAt,
        checkedInAt: b.checkedInAt,
      }));
    },

    async assignStaff(actorId, eventId, input) {
      await getOwnEvent(requireActor(actorId), eventId);
      const body = requireObject(input);
      let targetUser = null;
      if (body.staffId) {
        targetUser = await repository.findUserById(String(body.staffId).trim());
      } else if (body.email) {
        targetUser = await repository.findUserByEmail(String(body.email).trim().toLowerCase());
      } else {
        throw new DomainError('VALIDATION', 'Provide a staff email or staffId');
      }

      if (!targetUser) {
        throw new DomainError('NOT_FOUND', 'Staff account not found');
      }
      if (targetUser.role !== 'staff') {
        throw new DomainError('VALIDATION', 'Only accounts with the staff role can be assigned to door check-in');
      }

      await repository.assignStaffToEvent(eventId, targetUser.id);
      return {
        eventId,
        staffId: targetUser.id,
        name: targetUser.name || '',
        email: targetUser.email || '',
      };
    },

    async listStaffEvents(actorId) {
      const staffId = requireActor(actorId);
      const events = await repository.listAssignedEventsForStaff(staffId);
      return Promise.all(events.map(withTiers));
    },

    // Drafts are only visible to their organizer. To anyone else they do not exist.
    async getEvent(actorId, eventId) {
      const event = await getEvent(eventId);
      if (event.status !== 'published' && event.organizerId !== actorId) {
        throw new DomainError('NOT_FOUND', 'Event not found');
      }
      return withTiers(event);
    },

    async searchPublishedEvents(criteria = {}, sortBy = 'date') {
      const published = (await repository.listEvents()).filter((event) => event.status === 'published');
      const summaries = await Promise.all(
        published.map(async (event) => summarizeEvent(event, await repository.listTiersForEvent(event.id))),
      );
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}
