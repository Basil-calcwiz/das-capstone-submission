export const SECURITY_HEADERS = Object.freeze({
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
});

// Scalar interactive API docs (/docs) loads its standalone bundle from jsDelivr CDN,
// while still keeping zero inline scripts (initialization lives in /js/pages/docs.js).
const DOCS_CSP =
  "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; img-src 'self' data: https:; connect-src 'self' https://cdn.jsdelivr.net; font-src 'self' data: https://cdn.jsdelivr.net https://fonts.gstatic.com; object-src 'none'; base-uri 'self'";

/**
 * Apply security headers to an outgoing HTTP ServerResponse.
 * @param {import('node:http').ServerResponse} response
 * @param {string} [pathname]
 */
export function applySecurityHeaders(response, pathname = '') {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (name === 'content-security-policy' && (pathname === '/docs' || pathname === '/docs.html')) {
      response.setHeader(name, DOCS_CSP);
    } else {
      response.setHeader(name, value);
    }
  }
}
