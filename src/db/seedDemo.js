import { hashPassword } from '../lib/password.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { createBookingService } from '../services/bookingService.js';
import { createEventService } from '../services/eventService.js';
import { WaitlistService } from '../services/waitlistService.js';

export const DEMO_PASSWORD = 'Password123!';

export const DEMO_USERS = [
  {
    id: 'org-1',
    name: 'Tunde Bakare (Lagos Live)',
    email: 'organizer@pulsetix.ng',
    role: 'organizer',
  },
  {
    id: 'org-2',
    name: 'Amina Yusuf (Abuja Events)',
    email: 'amina@pulsetix.ng',
    role: 'organizer',
  },
  {
    id: 'att-ada',
    name: 'Adaobi Okafor',
    email: 'ada@pulsetix.ng',
    role: 'attendee',
  },
  {
    id: 'att-chidi',
    name: 'Chidi Nwosu',
    email: 'chidi@pulsetix.ng',
    role: 'attendee',
  },
  {
    id: 'staff-1',
    name: 'Musa Danjuma (Door Staff)',
    email: 'staff@pulsetix.ng',
    role: 'staff',
  },
];

const DEMO_EVENTS = [
  {
    organizerId: 'org-1',
    event: {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Landmark Centre, Victoria Island',
      startsAt: '2026-12-20T17:00:00Z',
    },
    tiers: [
      { name: 'General', priceCents: 500000, capacity: 100 },
      { name: 'VIP Lounge', priceCents: 1500000, capacity: 20 },
    ],
    assignStaff: true,
  },
  {
    organizerId: 'org-1',
    event: {
      title: 'Afrobeats Night Live',
      city: 'Lagos',
      venue: 'Eko Hotel Convention Centre',
      startsAt: '2026-12-28T20:00:00Z',
    },
    tiers: [
      { name: 'Regular', priceCents: 800000, capacity: 300 },
      { name: 'VIP Table for 4', priceCents: 6000000, capacity: 1 },
    ],
    assignStaff: true,
  },
  {
    organizerId: 'org-2',
    event: {
      title: 'Abuja Design Summit',
      city: 'Abuja',
      venue: 'Transcorp Hilton',
      startsAt: '2027-01-16T09:00:00Z',
    },
    tiers: [
      { name: 'Standard Delegate', priceCents: 1000000, capacity: 150 },
      { name: 'Executive Pass', priceCents: 2500000, capacity: 25 },
    ],
    assignStaff: false,
  },
  {
    organizerId: 'org-2',
    event: {
      title: 'Ibadan Book Fair',
      city: 'Ibadan',
      venue: 'University of Ibadan',
      startsAt: '2027-02-06T10:00:00Z',
    },
    tiers: [{ name: 'Free Entry', priceCents: 0, capacity: 500 }],
    assignStaff: false,
  },
  {
    organizerId: 'org-1',
    event: {
      title: 'Port Harcourt Tech Safari',
      city: 'Port Harcourt',
      venue: 'Hotel Presidential',
      startsAt: '2027-02-20T10:00:00Z',
    },
    tiers: [{ name: 'General Pass', priceCents: 600000, capacity: 150 }],
    assignStaff: true,
  },
  {
    organizerId: 'org-2',
    event: {
      title: 'Enugu Innovation & Tech Summit',
      city: 'Enugu',
      venue: 'The Dome Event Centre',
      startsAt: '2027-03-05T09:00:00Z',
    },
    tiers: [{ name: 'Standard Delegate', priceCents: 500000, capacity: 200 }],
    assignStaff: false,
  },
];

/**
 * Idempotently seeds virtual demo users, events, staff assignments, and sample bookings
 * for local development and evaluation. Never called in production (NODE_ENV=production).
 */
export async function seedDemoData(repository, { quiet = false } = {}) {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  let usersCreated = 0;

  for (const demo of DEMO_USERS) {
    const existingById = await repository.findUserById(demo.id);
    const existingByEmail = await repository.findUserByEmail(demo.email);

    if (existingById) {
      if (!existingById.email || !existingById.passwordHash || !existingById.role) {
        await repository.updateUser({
          ...existingById,
          name: demo.name,
          email: demo.email,
          passwordHash,
          role: demo.role,
        });
        usersCreated += 1;
      }
    } else if (!existingByEmail) {
      await repository.insertUser({
        id: demo.id,
        name: demo.name,
        email: demo.email,
        passwordHash,
        role: demo.role,
        createdAt: new Date().toISOString(),
      });
      usersCreated += 1;
    }
  }

  const eventService = createEventService({ repository });
  const existingEvents = await repository.listEvents();
  let eventsCreated = 0;
  let lagosTechEvent = null;
  let afrobeatsEvent = null;

  if (existingEvents.length === 0) {
    for (const item of DEMO_EVENTS) {
      const created = await eventService.createEvent(item.organizerId, item.event);
      for (const tier of item.tiers) {
        await eventService.addTier(item.organizerId, created.id, tier);
      }
      const published = await eventService.publishEvent(item.organizerId, created.id);
      eventsCreated += 1;

      if (item.assignStaff) {
        await repository.assignStaffToEvent(published.id, 'staff-1');
      }
      if (published.title.includes('Lagos Tech')) lagosTechEvent = published;
      if (published.title.includes('Afrobeats')) afrobeatsEvent = published;
      if (!quiet) console.log(`Added ${published.title} (${published.id})`);
    }
  } else {
    // Ensure staff-1 is assigned to existing org-1 Lagos events
    for (const ev of existingEvents) {
      if (ev.organizerId === 'org-1') {
        await repository.assignStaffToEvent(ev.id, 'staff-1');
      }
      if (ev.title.includes('Lagos Tech')) {
        lagosTechEvent = await eventService.getEvent(ev.organizerId, ev.id);
      }
      if (ev.title.includes('Afrobeats')) {
        afrobeatsEvent = await eventService.getEvent(ev.organizerId, ev.id);
      }
    }
  }

  // Seed sample paid booking + sold-out waitlist scenario for Ada & Chidi if Ada has no bookings yet
  const adaBookings = await repository.listBookingsForUser('att-ada');
  if (adaBookings.length === 0 && lagosTechEvent && lagosTechEvent.tiers?.length > 0) {
    const paymentGateway = createMockPaymentGateway();
    const waitlistService = new WaitlistService({ repository });
    const bookingService = createBookingService({
      repository,
      paymentGateway,
      waitlistService,
      allowPaidCancellation: true,
    });

    const generalTier = lagosTechEvent.tiers[0];
    if (generalTier && generalTier.seatsLeft >= 2) {
      const b1 = await bookingService.book('att-ada', { tierId: generalTier.id, quantity: 2 });
      await bookingService.pay('att-ada', b1.reference, { paymentToken: 'tok_success' });
    }

    if (afrobeatsEvent && afrobeatsEvent.tiers?.length > 1) {
      const tableTier = afrobeatsEvent.tiers[1]; // capacity 1
      if (tableTier && tableTier.seatsLeft >= 1) {
        const b2 = await bookingService.book('att-ada', { tierId: tableTier.id, quantity: 1 });
        await bookingService.pay('att-ada', b2.reference, { paymentToken: 'tok_bank_transfer' });
        // Now Table for 4 is sold out -> Chidi joins waitlist
        try {
          await waitlistService.join({ userId: 'att-chidi', tierId: tableTier.id, quantity: 1 });
        } catch {
          // Ignore if already on waitlist
        }
      }
    }
  }

  return { usersCreated, eventsCreated };
}
