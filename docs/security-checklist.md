# Security Checklist

This document details what the Event Ticketing Capstone protects and how each defense is implemented across the stack.

---

## 1. Secrets Management
- [x] **No Secrets in Source Control:** `.env` and SQLite database files (`data/*.db`) are strictly excluded in `.gitignore`.
- [x] **Separation of Secrets:** Login session tokens (`JWT_SECRET`) and QR check-in ticket tokens (`TICKET_SECRET`) use separate cryptographic keys.
- [x] **No In-Code Production Defaults:** Production requires explicit environment variables; fallback secrets are permitted only in `NODE_ENV=test`.
- [x] **Template Provided:** `.env.example` documents all required environment variables with safe placeholders.

---

## 2. Password & Authentication Security
- [x] **Key Derivation:** User passwords are hashed using Node's native `scrypt` (`N=16384, r=8, p=1, maxmem=32MB`).
- [x] **Unique Salt:** Each password hash uses 16 bytes of cryptographically secure random salt generated via `crypto.randomBytes(16)`.
- [x] **Constant-Time Verification:** Password hash and HMAC comparisons use `crypto.timingSafeEqual` to eliminate timing attacks.
- [x] **Anti-Enumeration & Consistent Errors:** Failed login attempts return generic `Invalid email or password` (HTTP 400) to prevent user enumeration.

---

## 3. JWT & Ticket Token Security
- [x] **Strict Algorithm Enforcement:** JWT verification verifies `alg === 'HS256'` explicitly, preventing algorithm confusion (`none` algorithm or asymmetric/symmetric key confusion).
- [x] **Expiration Enforcement:** Tokens enforce `exp` timestamps; expired tokens are rejected with `UNAUTHENTICATED`.
- [x] **Privacy & Zero PII in QR Codes:** Ticket QR tokens contain **only** `{ reference, issuedAt }`. Attendee names, email addresses, and phone numbers are never embedded in the QR code.
- [x] **Tamper Resistance:** Any payload modification or invalid signature is rejected with `INVALID_TOKEN`.

---

## 4. Concurrency & State Machine Guarantees
- [x] **Atomic Seat Reservations:** Seat reservations use atomic SQL conditional statements (`UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`) to guarantee zero overselling.
- [x] **Atomic Check-in:** Ticket check-in transitions from `paid` to `checked_in` using a single atomic SQL statement (`UPDATE bookings SET status = 'checked_in', checked_in_at = ? WHERE reference = ? AND status = 'paid'`).
- [x] **Simultaneous Scan Defense:** When two staff members scan the exact same QR code simultaneously, exactly one is admitted and the second receives `DUPLICATE_SCAN`.
- [x] **Invalid State Rejection:** Cancelled, refunded, or unpaid bookings are rejected upon check-in.

---

## 5. HTTP & Browser Defense
- [x] **Content-Security-Policy (CSP):** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'`. No inline scripts are permitted anywhere on the frontend.
- [x] **X-Content-Type-Options:** Set to `nosniff` on all responses to prevent MIME-confusion attacks.
- [x] **Referrer-Policy:** Set to `strict-origin-when-cross-origin` to prevent leakage of sensitive path parameters to third parties.
- [x] **Clickjacking Defense:** `X-Frame-Options: DENY` prevents unauthorized framing.
- [x] **Path Traversal Protection:** Static file server validates paths against `realpath(publicDirectory)` to reject any attempt to escape into parent directories.

---

## 6. Rate Limiting
- [x] **Brute-Force Protection:** `/api/auth/login` is protected by an in-memory sliding-window rate limiter per client IP.
- [x] **Door Scanner Protection:** `/api/checkin` is rate-limited per IP to mitigate denial-of-service or automated token brute-forcing.
- [x] **Standard Response:** Exceeded limits return HTTP 429 (`RATE_LIMITED`).

---

## 7. Role-Based Access Control (RBAC) & Production Hygiene
- [x] **Role Hierarchy:** Supported roles: `organizer`, `staff`, `attendee`.
- [x] **Organizer Isolation:** Only `organizer` accounts can create events (`staff` receives `403 FORBIDDEN`). Organizers can edit (`PATCH /api/events/:id`), view bookings (`GET /api/events/:id/bookings`), and assign door staff (`POST /api/events/:id/staff`) **only for their own events**.
- [x] **Default-Deny Staff Check-In:** Newly registered or unassigned `staff` accounts are rejected with `403 FORBIDDEN` on `/api/checkin` until explicitly assigned to that event by its owning organizer. Staff assignment validates that the target account already has `role === 'staff'` (no silent privilege escalation).
- [x] **Resource Ownership:** Attendees can only view, pay for, and cancel their own bookings.
- [x] **Dev-Only Demo Mode:** Auto-seeding virtual accounts and the 1-Click Demo Role Switcher are strictly disabled when `NODE_ENV=production` (`GET /api/meta` returns `{ demoMode: false }`), and missing `TICKET_SECRET` fails fast with `CONFIG_ERROR`.
- [x] **PCI-DSS Sandbox Hygiene:** Checkout is explicitly tagged as Simulated / Sandbox and transmits only opaque mock tokens (`tok_success`, `tok_verve_success`, `tok_bank_transfer`, `tok_ussd_success`) — never raw card PANs or CVVs.
- [x] **Zero-XSS & Safe CSV Exports:** Frontend constructs all DOM and SVG nodes via `el()` / `document.createElementNS()` (zero `innerHTML` with user data). Organizer CSV exports include UTF-8 BOM (`\uFEFF`) and neutralize Excel formula injection (`^[=+\-@\t\r]`).
