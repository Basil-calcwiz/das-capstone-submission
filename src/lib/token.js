import { createHmac, timingSafeEqual } from 'node:crypto';
import { JWT_SECRET } from '../config.js';
import { DomainError } from '../domain/errors.js';

function base64UrlEncode(str) {
  return Buffer.from(str, 'utf8').toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

/**
 * Sign an HS256 JWT token with an expiration time.
 * @param {object} payload 
 * @param {object} options 
 * @returns {string} Signed JWT string
 */
export function signToken(payload, { expiresInSeconds = 24 * 60 * 60, secret = JWT_SECRET } = {}) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const nowSeconds = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: nowSeconds,
    exp: nowSeconds + expiresInSeconds,
  };

  const headerEncoded = base64UrlEncode(JSON.stringify(header));
  const payloadEncoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = createHmac('sha256', secret)
    .update(`${headerEncoded}.${payloadEncoded}`)
    .digest('base64url');

  return `${headerEncoded}.${payloadEncoded}.${signature}`;
}

/**
 * Verify an HS256 JWT token, ensuring strict algorithm check, HMAC verification, and expiry.
 * @param {string} token 
 * @param {object} options 
 * @returns {object} Decoded payload
 */
export function verifyToken(token, { secret = JWT_SECRET } = {}) {
  if (typeof token !== 'string') {
    throw new DomainError('UNAUTHENTICATED', 'Token is missing or invalid');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new DomainError('UNAUTHENTICATED', 'Malformed token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;

  let header;
  try {
    header = JSON.parse(base64UrlDecode(headerB64));
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Invalid token header');
  }

  // Strictly enforce HS256 - reject any other algorithm (e.g. none, HS384, RS256)
  if (header?.alg !== 'HS256') {
    throw new DomainError('UNAUTHENTICATED', 'Unsupported or invalid token algorithm');
  }

  // Verify HMAC-SHA256 signature with constant-time comparison
  const expectedSignature = createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signatureB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');

  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    throw new DomainError('UNAUTHENTICATED', 'Invalid token signature');
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Invalid token payload');
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && nowSeconds > payload.exp) {
    throw new DomainError('UNAUTHENTICATED', 'Token has expired');
  }

  return payload;
}
