import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function base64UrlEncode(str) {
  return Buffer.from(str, 'utf8').toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

const DEV_TICKET_SECRET = 'dev-ticket-secret-local-only-not-for-production';

function getSecret(explicitSecret) {
  const secret = explicitSecret || process.env.TICKET_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new DomainError('CONFIG_ERROR', 'TICKET_SECRET environment variable is required in production');
    }
    return DEV_TICKET_SECRET;
  }
  return secret;
}

export function assertTicketSecretConfigured(explicitSecret) {
  return getSecret(explicitSecret);
}

/**
 * Sign a ticket token with HMAC-SHA256.
 * The payload holds ONLY the booking reference and an issued-at time (no names or emails).
 *
 * @param {{ reference: string, issuedAt?: string }} payload
 * @param {{ secret?: string }} options
 * @returns {string} token in `payloadEncoded.signature` format
 */
export function signTicketToken({ reference, issuedAt = new Date().toISOString() }, { secret } = {}) {
  const resolvedSecret = getSecret(secret);
  if (!reference || typeof reference !== 'string') {
    throw new DomainError('VALIDATION', 'Ticket reference is required');
  }

  const payload = {
    reference,
    issuedAt,
  };

  const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
  const signature = createHmac('sha256', resolvedSecret)
    .update(payloadEncoded)
    .digest('base64url');

  return `${payloadEncoded}.${signature}`;
}

/**
 * Verify a ticket token using constant-time comparison.
 *
 * @param {string} token
 * @param {{ secret?: string }} options
 * @returns {{ reference: string, issuedAt: string }}
 */
export function verifyTicketToken(token, { secret } = {}) {
  const resolvedSecret = getSecret(secret);
  if (typeof token !== 'string' || !token) {
    throw new DomainError('INVALID_TOKEN', 'Ticket token is missing or invalid');
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new DomainError('INVALID_TOKEN', 'Ticket token format is invalid');
  }

  const [payloadEncoded, signature] = parts;

  const expectedSignature = createHmac('sha256', resolvedSecret)
    .update(payloadEncoded)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');

  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    throw new DomainError('INVALID_TOKEN', 'Ticket token signature is invalid');
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadEncoded));
  } catch {
    throw new DomainError('INVALID_TOKEN', 'Ticket token payload is corrupted');
  }

  if (!payload?.reference || !payload?.issuedAt) {
    throw new DomainError('INVALID_TOKEN', 'Ticket token missing required fields');
  }

  return payload;
}
