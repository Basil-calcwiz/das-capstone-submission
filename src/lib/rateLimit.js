import { DomainError } from '../domain/errors.js';

/**
 * In-memory sliding window rate limiter per client IP.
 * Used to protect authentication (brute-force login) and ticket check-in endpoints.
 *
 * @param {object} options
 * @param {number} [options.windowMs=60000] - Window size in milliseconds (default 1 minute)
 * @param {number} [options.maxRequests=10] - Maximum allowed hits per window
 * @param {() => number} [options.now=() => Date.now()]
 */
export function createRateLimiter({
  windowMs = 60 * 1000,
  maxRequests = 10,
  now = () => Date.now(),
} = {}) {
  const hits = new Map();

  return {
    check(ip = 'unknown') {
      const currentTime = now();
      const windowStart = currentTime - windowMs;

      let timestamps = hits.get(ip) || [];
      timestamps = timestamps.filter((t) => t > windowStart);

      if (timestamps.length >= maxRequests) {
        hits.set(ip, timestamps);
        return false;
      }

      timestamps.push(currentTime);
      hits.set(ip, timestamps);
      return true;
    },

    assertNotLimited(ip = 'unknown', message = 'Too many requests from this IP, please try again later') {
      if (!this.check(ip)) {
        throw new DomainError('RATE_LIMITED', message);
      }
    },

    reset() {
      hits.clear();
    },
  };
}
