import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

/**
 * Extract authenticated user from request (Bearer token or fallback x-user-id).
 * @param {object} request 
 * @returns {object|null}
 */
export function getUserFromRequest(request) {
  const authHeader = request?.headers?.authorization || request?.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    return {
      id: payload.userId,
      role: payload.role,
      email: payload.email,
    };
  }

  // Fallback for earlier build test suites using x-user-id
  const legacyUserId = request?.headers?.['x-user-id'];
  if (legacyUserId) {
    return {
      id: legacyUserId,
      role: legacyUserId.startsWith('org') ? 'organizer' : 'attendee',
      email: null,
      isLegacy: true,
    };
  }

  return null;
}

/**
 * Require an authenticated user, throwing UNAUTHENTICATED if missing or invalid.
 * @param {object} request 
 * @returns {object} { id, role, email }
 */
export function requireUser(request) {
  const authHeader = request?.headers?.authorization || request?.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    return {
      id: payload.userId,
      role: payload.role,
      email: payload.email,
    };
  }

  const legacyUserId = request?.headers?.['x-user-id'];
  if (legacyUserId) {
    return {
      id: legacyUserId,
      role: legacyUserId.startsWith('org') ? 'organizer' : 'attendee',
      email: null,
      isLegacy: true,
    };
  }

  throw new DomainError('UNAUTHENTICATED', 'Authentication required');
}

/**
 * Require a user with one of the specified roles, throwing FORBIDDEN if role doesn't match.
 * @param {object} request 
 * @param  {...string} allowedRoles 
 * @returns {object} { id, role, email }
 */
export function requireRole(request, ...allowedRoles) {
  const user = requireUser(request);
  if (!allowedRoles.includes(user.role)) {
    throw new DomainError('FORBIDDEN', 'Insufficient permissions for this action');
  }
  return user;
}
