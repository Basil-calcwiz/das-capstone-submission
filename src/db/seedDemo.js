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
 * Idempotently seeds virtual demo users, events for BOTH organizers (Tunde & Amina),
 * staff assignments (Tunde's events only), and sample paid/pending/waitlist state
 * on both fresh DBs and pre-existing DBs. Never called in production (NODE_ENV=production).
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
  const byTitle = new Map(existingEvents.map((e) => [e.title.toLowerCase(), e]));
  let eventsCreated = 0;

  // Ensure every demo event exists; if Amina (org-2) has 0 events in an older DB, seed hers too.
  for (const item of DEMO_EVENTS) {
    const existing = byTitle.get(item.event.title.toLowerCase());
    if (!existing) {
      const created = await eventService.createEvent(item.organizerId, item.event);
      for (const tier of item.tiers) {
        await eventService.addTier(item.organizerId, created.id, tier);
      }
      const published = await eventService.publishEvent(item.organizerId, created.id);
      byTitle.set(published.title.toLowerCase(), published);
      eventsCreated += 1;
      if (!quiet) console.log(`Added ${published.title} (${published.id})`);
    }
  }

  // Guarantee Amina (org-2) owns at least Abuja Design Summit & Enugu Summit even on legacy DBs
  const aminaEvents = await repository.listEventsByOrganizer('org-2');
  if (aminaEvents.length === 0) {
    for (const item of DEMO_EVENTS.filter((d) => d.organizerId === 'org-2')) {
      const created = await eventService.createEvent('org-2', {
        ...item.event,
        title: `${item.event.title} (Abuja Edition)`.replace(' (Abuja Edition)', ''),
      });
      for (const tier of item.tiers) {
        await eventService.addTier('org-2', created.id, tier);
      }
      await eventService.publishEvent('org-2', created.id);
      eventsCreated += 1;
    }
  }

  // Explicitly assign Musa (staff-1) ONLY to Tunde's (org-1) events — never Amina's (org-2)
  const tundeEvents = await repository.listEventsByOrganizer('org-1');
  for (const ev of tundeEvents) {
    await repository.assignStaffToEvent(ev.id, 'staff-1');
  }

  const lagosTech = tundeEvents.find((e) => e.title.toLowerCase().includes('lagos tech'));
  const afrobeats = tundeEvents.find((e) => e.title.toLowerCase().includes('afrobeats'));
  const phSafari = tundeEvents.find((e) => e.title.toLowerCase().includes('port harcourt'));
  const aminaList = await repository.listEventsByOrganizer('org-2');
  const abujaSummit = aminaList.find((e) => e.title.toLowerCase().includes('abuja')) || aminaList[0];

  const paymentGateway = createMockPaymentGateway();
  const waitlistService = new WaitlistService({ repository });
  const bookingService = createBookingService({
    repository,
    paymentGateway,
    waitlistService,
    allowPaidCancellation: true,
  });

  // Ensure Adaobi has: 1) Paid QR ticket (Lagos Tech), 2) Refundable Paid ticket on sold-out tier (Afrobeats), 3) Pending hold (PH Safari)
  const adaBookings = await repository.listBookingsForUser('att-ada');
  if (adaBookings.length === 0) {
    if (lagosTech) {
      const detail = await eventService.getEvent('org-1', lagosTech.id);
      if (detail.tiers[0]?.seatsLeft >= 2) {
        const b1 = await bookingService.book('att-ada', { tierId: detail.tiers[0].id, quantity: 2 });
        await bookingService.pay('att-ada', b1.reference, { paymentToken: 'tok_success' });
      }
    }

    if (afrobeats) {
      const detail = await eventService.getEvent('org-1', afrobeats.id);
      const tableTier = detail.tiers.find((t) => t.capacity === 1) || detail.tiers[1];
      if (tableTier && tableTier.seatsLeft >= 1) {
        const b2 = await bookingService.book('att-ada', { tierId: tableTier.id, quantity: 1 });
        await bookingService.pay('att-ada', b2.reference, { paymentToken: 'tok_bank_transfer' });
      }
    }

    if (phSafari) {
      const detail = await eventService.getEvent('org-1', phSafari.id);
      if (detail.tiers[0]?.seatsLeft >= 1) {
        await bookingService.book('att-ada', { tierId: detail.tiers[0].id, quantity: 1 });
      }
    }
  }

  // Ensure Chidi is on the waitlist for Afrobeats sold-out 1-seat tier
  if (afrobeats) {
    const detail = await eventService.getEvent('org-1', afrobeats.id);
    const tableTier = detail.tiers.find((t) => t.capacity === 1) || detail.tiers[1];
    if (tableTier && tableTier.seatsLeft === 0) {
      const existingW = await repository.findWaitlistByTierAndUser(tableTier.id, 'att-chidi');
      if (!existingW) {
        try {
          await waitlistService.join({ userId: 'att-chidi', tierId: tableTier.id, quantity: 1 });
        } catch {}
      }
    }
  }

  // Ensure Amina's Abuja Design Summit has a live paid booking (Chidi) so Amina's dashboard & unassigned-staff 403 work immediately
  if (abujaSummit) {
    const abujaBookings = await repository.listBookingsForEvent(abujaSummit.id);
    if (abujaBookings.length === 0) {
      const detail = await eventService.getEvent('org-2', abujaSummit.id);
      if (detail.tiers[0]?.seatsLeft >= 1) {
        const bAmina = await bookingService.book('att-chidi', { tierId: detail.tiers[0].id, quantity: 1 });
        await bookingService.pay('att-chidi', bAmina.reference, { paymentToken: 'tok_verve_success' });
      }
    }
  }

  return { usersCreated, eventsCreated };
}
