import { DomainError } from './errors.js';

const MS_IN_DAY = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * MS_IN_DAY;
const TWO_DAYS_MS = 2 * MS_IN_DAY;

/**
 * Pure function to calculate refund amount and percentage according to course policy:
 * - 7 days or more before the event: 100% refund
 * - 2 days to <7 days: 50% refund
 * - Under 2 days: 0% refund (seats are still released)
 * - An exact boundary belongs to the better tier
 * - Event that has already started throws EVENT_STARTED
 *
 * @param {object} params
 * @param {number} params.amountCents - Total cents paid for the booking
 * @param {string|Date} params.startsAt - Event start time
 * @param {string|Date} [params.now] - Current time
 * @returns {{ refundCents: number, percent: number }}
 */
export function calculateRefund({ amountCents, startsAt, now = new Date() }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be a non-negative whole number');
  }

  const startsTime = startsAt instanceof Date ? startsAt.getTime() : new Date(startsAt).getTime();
  if (Number.isNaN(startsTime)) {
    throw new DomainError('VALIDATION', 'startsAt must be a valid date');
  }

  const nowTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (Number.isNaN(nowTime)) {
    throw new DomainError('VALIDATION', 'now must be a valid date');
  }

  const diffMs = startsTime - nowTime;
  if (diffMs <= 0) {
    throw new DomainError('EVENT_STARTED', 'Cannot refund a booking for an event that has already started');
  }

  let percent;
  if (diffMs >= SEVEN_DAYS_MS) {
    percent = 100;
  } else if (diffMs >= TWO_DAYS_MS) {
    percent = 50;
  } else {
    percent = 0;
  }

  const refundCents = Math.floor((amountCents * percent) / 100);
  return { refundCents, percent };
}
