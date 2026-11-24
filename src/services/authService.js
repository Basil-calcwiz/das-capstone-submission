import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ALLOWED_ROLES = ['attendee', 'organizer', 'staff'];

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name || '',
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export class AuthService {
  #repo;

  constructor(repository) {
    this.#repo = repository;
  }

  async signup({ email, password, role = 'attendee', name = '' }) {
    if (typeof email !== 'string' || !email.includes('@') || !email.trim()) {
      throw new DomainError('VALIDATION', 'A valid email is required');
    }
    const cleanEmail = email.trim().toLowerCase();

    if (typeof password !== 'string' || password.length < 8) {
      throw new DomainError('VALIDATION', 'Password must be at least 8 characters');
    }

    if (!ALLOWED_ROLES.includes(role)) {
      throw new DomainError('VALIDATION', 'Role must be one of: attendee, organizer, staff');
    }

    const existing = await this.#repo.findUserByEmail(cleanEmail);
    if (existing) {
      throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
    }

    const passwordHash = await hashPassword(password);
    const user = {
      id: newId(),
      name: String(name || '').trim(),
      email: cleanEmail,
      passwordHash,
      role,
      createdAt: new Date().toISOString(),
    };

    try {
      await this.#repo.insertUser(user);
    } catch (err) {
      if (err.message?.includes('UNIQUE') || err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      throw err;
    }

    const token = signToken({ userId: user.id, role: user.role, email: user.email });
    return { user: sanitizeUser(user), token };
  }

  async login({ email, password }) {
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await this.#repo.findUserByEmail(cleanEmail);
    if (!user || !user.passwordHash) {
      // Uniform timing/error to prevent user enumeration
      throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new DomainError('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const token = signToken({ userId: user.id, role: user.role, email: user.email });
    return { user: sanitizeUser(user), token };
  }

  async me(userId) {
    if (!userId) {
      throw new DomainError('UNAUTHENTICATED', 'Authentication required');
    }
    const user = await this.#repo.findUserById(userId);
    if (!user) {
      throw new DomainError('UNAUTHENTICATED', 'User not found');
    }
    return sanitizeUser(user);
  }
}
