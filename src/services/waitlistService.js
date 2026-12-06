import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';

export const OFFER_HOLD_MS = 10 * 60 * 1000; // 10 minutes hold for waitlist offers

export class WaitlistService {
  #repo;
  #now;

  constructor({ repository, now = () => new Date() }) {
    this.#repo = repository;
    this.#now = typeof now === 'function' ? now : () => now;
  }

  async join({ userId, tierId, quantity = 1 }) {
    if (!userId || typeof userId !== 'string') {
      throw new DomainError('UNAUTHENTICATED', 'Authentication required to join waitlist');
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw new DomainError('VALIDATION', 'Quantity must be between 1 and 10');
    }

    const tier = await this.#repo.findTier(tierId);
    if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');

    const seatsAvailable = tier.capacity - tier.sold;
    if (seatsAvailable >= quantity) {
      throw new DomainError('NOT_SOLD_OUT', 'Seats are currently available; book them directly');
    }

    const existing = await this.#repo.findWaitlistByTierAndUser(tierId, userId);
    if (existing) {
      throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this ticket tier');
    }

    const entry = {
      id: newId(),
      tierId,
      userId,
      quantity,
      status: 'waiting',
      createdAt: this.#now().toISOString(),
    };

    return await this.#repo.insertWaitlist(entry);
  }

  async offerNextSeats(tierId) {
    const tier = await this.#repo.findTier(tierId);
    if (!tier) return null;

    const available = tier.capacity - tier.sold;
    if (available <= 0) return null;

    const next = await this.#repo.findNextInWaitlist(tierId);
    if (!next || next.quantity > available) return null;

    // Reserve seats atomically for the offered attendee
    const reserved = await this.#repo.reserveSeats(tierId, next.quantity);
    if (!reserved) return null;

    const currentTime = this.#now();
    next.status = 'offered';
    next.offeredAt = currentTime.toISOString();
    next.offerExpiresAt = new Date(currentTime.getTime() + OFFER_HOLD_MS).toISOString();

    return await this.#repo.updateWaitlist(next);
  }

  async acceptOffer(userId, waitlistId) {
    if (!userId) throw new DomainError('UNAUTHENTICATED', 'Authentication required');

    const entry = await this.#repo.findWaitlistEntry(waitlistId);
    if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist offer not found');
    if (entry.userId !== userId) throw new DomainError('FORBIDDEN', 'Cannot accept an offer belonging to another user');

    if (entry.status === 'accepted') return entry;
    if (entry.status !== 'offered') {
      throw new DomainError('INVALID_STATE', 'No active offer available to accept');
    }

    const nowTime = this.#now().getTime();
    const expiresTime = new Date(entry.offerExpiresAt).getTime();

    if (nowTime > expiresTime) {
      entry.status = 'expired';
      await this.#repo.updateWaitlist(entry);
      await this.#repo.releaseSeats(entry.tierId, entry.quantity);
      await this.offerNextSeats(entry.tierId);
      throw new DomainError('OFFER_EXPIRED', 'This offer has expired and passed to the next in line');
    }

    entry.status = 'accepted';
    return await this.#repo.updateWaitlist(entry);
  }

  async expireOffers() {
    const nowIso = this.#now().toISOString();
    const expiredList = await this.#repo.listExpiredWaitlistOffers(nowIso);

    for (const entry of expiredList) {
      entry.status = 'expired';
      await this.#repo.updateWaitlist(entry);
      await this.#repo.releaseSeats(entry.tierId, entry.quantity);
      await this.offerNextSeats(entry.tierId);
    }

    return expiredList.length;
  }

  async getStatus(userId, tierId) {
    if (!userId || !tierId) return null;
    const entry = await this.#repo.findWaitlistByTierAndUser(tierId, userId);
    if (!entry) return null;
    const queue = await this.#repo.listWaitlistForTier(tierId);
    const idx = queue.findIndex((item) => item.id === entry.id);
    return { ...entry, position: idx >= 0 ? idx + 1 : undefined };
  }

  async listForUser(userId) {
    if (!userId) return [];
    const entries = await this.#repo.listWaitlistForUser(userId);
    return Promise.all(
      entries.map(async (entry) => {
        const tier = await this.#repo.findTier(entry.tierId);
        const event = tier ? await this.#repo.findEvent(tier.eventId) : null;
        const queue = await this.#repo.listWaitlistForTier(entry.tierId);
        const idx = queue.findIndex((item) => item.id === entry.id);
        return {
          ...entry,
          position: idx >= 0 ? idx + 1 : undefined,
          tierName: tier?.name || 'Ticket',
          priceCents: tier?.priceCents ?? 0,
          eventId: event?.id || tier?.eventId,
          eventTitle: event?.title || 'Event',
          eventCity: event?.city || '',
          eventStartsAt: event?.startsAt || '',
        };
      }),
    );
  }
}
