// A pretend payment provider. No real money moves.
//
// It never sees a card number. In a real shop the browser sends the card to the
// provider and gets back a token; we only ever pass that token along.
// For the mock, the token decides the outcome:
//   'tok_success'  -> the charge succeeds
//   'tok_declined' -> the charge is declined
// Any other token is treated as declined as well.
//
// charge() is idempotent: a second successful call with the same key returns the
// first charge instead of charging again. A declined attempt is not remembered,
// so the attendee can try again with another card.

import { newId } from '../domain/ids.js';

export const SUCCESS_TOKEN = 'tok_success';
export const DECLINED_TOKEN = 'tok_declined';
export const VERVE_SUCCESS_TOKEN = 'tok_verve_success';
export const VERVE_DECLINED_TOKEN = 'tok_verve_declined';
export const BANK_TRANSFER_TOKEN = 'tok_bank_transfer';
export const USSD_SUCCESS_TOKEN = 'tok_ussd_success';

const SUCCEEDED_TOKENS = new Set([
  SUCCESS_TOKEN,
  VERVE_SUCCESS_TOKEN,
  BANK_TRANSFER_TOKEN,
  USSD_SUCCESS_TOKEN,
]);

export function createMockPaymentGateway({ delayMs = 0 } = {}) {
  const chargesByKey = new Map();
  let chargeCount = 0;

  return {
    async charge({ amountCents, paymentToken, idempotencyKey }) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));

      const previous = chargesByKey.get(idempotencyKey);
      if (previous) return previous;

      if (!SUCCEEDED_TOKENS.has(paymentToken)) {
        return {
          status: 'declined',
          reason: paymentToken === VERVE_DECLINED_TOKEN ? 'Verve card declined by issuer' : 'Card declined',
        };
      }

      chargeCount += 1;
      const result = { status: 'succeeded', chargeId: `ch_${newId()}`, amountCents };
      chargesByKey.set(idempotencyKey, result);
      return result;
    },

    async refund({ chargeId, amountCents }) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      return { status: 'succeeded', refundId: `re_${newId()}`, chargeId, amountCents };
    },

    // For tests: how many times money was actually taken.
    get chargeCount() {
      return chargeCount;
    },
  };
}
