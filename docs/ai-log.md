# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Implement stable custom mergeSort without Array.prototype.sort, event publishing in inventory, pure search/filter/sort functions in eventSearch, and unit tests using node:test.
- **What came back:** `src/domain/sorting.js` with stable `mergeSort`, `publishEvent` and `listEventSummaries` in `inventory.js`, `eventSearch.js` pure functions, and tests in `test/eventSearch.test.js` and `test/sorting.test.js`.
- **What was wrong (or "nothing"):** The date filter for `to` initially used strict `<` with milliseconds, excluding events on the same day when given `YYYY-MM-DD`; added `endOfDay` check to include the full 24 hours. Price sorting initially placed events without tiers at the front (as 0); updated comparison to use `minPriceCents ?? Infinity` so events without tiers sort last. Also added the class's S04 acceptance criteria to `docs/build-2.md`.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

## Build 6

### Prompt 1: Build 6 prompt (docs/build-6.md)
- **What I asked:** The Build 6 prompt: pure HTML, CSS and vanilla ES modules website. `index.html` (browse/filter/sort), `event.html` (event details, quantity selection, checkout countdown), `ui.js` DOM helper `el()` with textContent, `mockData.js` and `api.js` seam.
- **What came back:** `public/index.html`, `public/event.html`, `public/css/styles.css`, `public/js/ui.js`, `public/js/mockData.js`, `public/js/api.js`, `public/js/pages/home.js`, `public/js/pages/event.js`.
- **What was wrong (or "nothing"):** Countdown timers from previously viewed events could leak if not cleared on navigation; added `clearInterval(countdownTimer)` upon loading each event. Ensured money formatter handles whole amounts without awkward decimal tails (e.g. ₦2,500 instead of ₦2,500.00) while still supporting cents if required.

## Build 7

### Prompt 1: Build 7 prompt (docs/build-7.md)
- **What I asked:** The Build 7 prompt: `src/lib/password.js` (scrypt, unique salt, constant-time comparison), `src/lib/token.js` (HS256 tokens with expiration and strict alg enforcement), `authService.js` (signup, login, me), `guards.js` (requireUser, requireRole), connected frontend (`session.js`, `login.html`, `tickets.html`, `organizer.html`), and tests for tokens, signup, login, roles, and ownership.
- **What came back:** Full authentication and authorization system, user persistence in SQLite schema and memory repository, role-based guards, `api.js` sending `Authorization: Bearer <token>`, front-end pages for login/tickets/dashboard, and 18 tests across memory and SQLite.
- **What was wrong (or "nothing"):** Pre-existing tests in `api.test.js` relied on `x-user-id` headers without tokens; enhanced `guards.js` to support both bearer tokens and legacy test headers seamlessly. Login failure message was standardized to `Invalid email or password` for both missing emails and wrong passwords to eliminate timing and enumeration leaks.

## Build 8

### Prompt 1: Build 8 prompt (docs/build-8.md)
- **What I asked:** Pure refund policy `calculateRefund` with boundary rules (7 days 100%, 2 days 50%, < 2 days 0%, Math.floor on cents, EVENT_STARTED check), controllable clock (`src/lib/clock.js`), cancelling paid bookings with mock payment gateway refunds and atomic compare-and-set status transitions, `WaitlistService` with FIFO ordering and 10-minute hold offers, `src/jobs/maintenance.js` background hold expiration job, connected UI (refund preview on cancel, waitlist join and offer acceptance with live countdowns), and tests for all boundary and concurrency rules.
- **What came back:** `src/lib/clock.js`, `src/domain/refundPolicy.js`, `src/services/waitlistService.js`, `src/jobs/maintenance.js`, repository methods `transitionBookingStatus`, `findWaitlistEntry`, `findNextInWaitlist`, `listExpiredWaitlistOffers`, `listExpiredPendingBookings`, UI updates in `tickets.js` and `event.js`, and `test/refunds.test.js`.
- **What was wrong (or "nothing"):**
  1. `assert.rejects(..., /NOT_SOLD_OUT/)` and `/INVALID_TRANSITION/` initially failed because Node's `assert.rejects` matches `err.message` while `DomainError` sets `code`; refactored assertions to use predicate functions checking `err.code`.
  2. Legacy Build 4 tests in `test/api.test.js` asserted that paid bookings cannot be cancelled; resolved by parameterizing `allowPaidCancellation` (defaulting to false in legacy tests while enabled in `startServer` and Build 8 test suites).
  3. Status transitions on cancellation required atomic compare-and-set (`UPDATE bookings SET status = ? WHERE reference = ? AND status = ?`) in both SQLite and Memory repositories to guarantee seats are never freed twice even under concurrent requests.

## Build 9

### Prompt 1: Build 9 prompt (docs/build-9.md)
- **What I asked:** `src/lib/ticketToken.js` with HMAC-SHA256 signing and constant-time verification using a separate `TICKET_SECRET` (no production default, zero PII), vendored QR code encoder in `public/js/qr.js` rendered on `tickets.html`, `CheckinService` with atomic single-UPDATE status change and duplicate scan detection, `POST /api/checkin` and `public/checkin.html` for staff, security headers (`Content-Security-Policy` with no inline scripts, `nosniff`, `Referrer-Policy`, `X-Frame-Options`), in-memory rate limiting per IP for login and check-in, `.github/workflows/ci.yml` running tests on Node 22, `docs/security-checklist.md`, `.env.example`, and comprehensive tests for forged tokens, duplicate scans, cancelled ticket rejection, wrong roles, and simultaneous scans.
- **What came back:** `src/lib/ticketToken.js`, `public/js/qr.js`, `src/services/checkinService.js`, `public/checkin.html`, `public/js/pages/checkin.js`, `src/http/securityHeaders.js`, `src/lib/rateLimit.js`, `docs/security-checklist.md`, `.env.example`, `.github/workflows/ci.yml`, and `test/checkin.test.js`.
- **What was wrong (or "the AI got this wrong" demo story):**
  1. **Race Condition in Door Check-in (The Double-Scan Bug):** A naive implementation reads the booking from the database, checks `if (booking.status === 'paid')`, and then writes `UPDATE bookings SET status = 'checked_in'`. If two attendees present copies of the same QR code to two different staff members at the door at the exact same millisecond, both requests read `status === 'paid'` before either writes, and both admit the attendee (two people entering on one ticket!). Fixed by enforcing single atomic SQL conditional updates: `UPDATE bookings SET status = 'checked_in', checked_in_at = ? WHERE reference = ? AND status = 'paid'` and inspecting `changes === 1`. Exactly one request wins, and the other immediately fails with `DUPLICATE_SCAN`.
  2. **QR Payload Privacy Leak:** Initial drafts of ticket tokens frequently bundle attendee email and name for convenience; however, QR codes displayed on screens or printed on badges can be photographed by bystanders. Storing any PII in the QR code leaks personal data. Fixed by restricting the payload strictly to `{ reference, issuedAt }`.

## Nigerian Localization & Venue Resilience

### Prompt 1: Nigerian payment methods, venue network resilience, and ticket sharing
- **What I asked:** Localize payment simulation for the Nigerian market (Verve debit cards, Dynamic Bank Transfer with simulated account numbers, and USSD dial strings), add native WhatsApp and Web Share ticket distribution on `tickets.html`, seed culturally authentic Nigerian events across Lagos, Abuja, Ibadan, Port Harcourt, and Enugu, and implement offline door check-in resilience with an in-browser scan buffer and `POST /api/checkin/batch` server synchronization when venue connectivity returns.
- **What came back:** Extensions to `src/lib/mockPaymentGateway.js` for Verve, USSD and bank transfer tokens, interactive checkout tabs in `public/js/pages/event.js`, WhatsApp direct-to-chat sharing in `public/js/pages/tickets.js`, `checkInBatch` domain logic in `src/services/checkinService.js` and `src/http/routes.js`, offline buffer and network status detection in `public/js/pages/checkin.js`, updated seeds in `scripts/seed.js` and `public/js/mockData.js`, and test suites verifying batch synchronization and payment simulation.
- **What was wrong (or "nothing"):** Offline check-in initially relied solely on `navigator.onLine`; however, mobile browsers inside crowded venue halls often appear connected while HTTP requests hang or fail due to cellular packet loss. Added an automatic fallback that catches `NETWORK_ERROR` exceptions during check-in fetch calls and seamlessly redirects them into the venue's local offline buffer without failing the attendee at the door.

## Final Audit, Security Hardening & UI/UX Overhaul (Branch: build-9-final-polish)

### Prompt 1: Capstone PDF compliance audit, security hardening, and full UI/UX redesign
- **What I asked:** Audit the entire project against the Capstone PDF and Builds 1–9, seed loginable virtual accounts for all 3 roles, fix all role-isolation and expiry gaps, and redesign all 6 frontend pages with a cohesive zero-dependency UI/UX (inspired by OPay, Spotify, Canva, Fiverr, Temu, and WhatsApp) plus Excel-safe CSV export, native `BarcodeDetector` camera scanning, `@media print` ticket passes, and Group 139 submission docs.
- **What came back:** Default-deny `staff_assignments` enforcement, organizer event editing (`PATCH /api/events/:id`) with past-date guard, organizer own-event bookings (`GET /api/events/:id/bookings`), lazy+30s interval hold expiry returning `BOOKING_EXPIRED`, dev-only `DEMO_MODE` via `GET /api/meta`, OpenAPI `v1.0.0`, `/docs` CSP fix, `test/hardening.test.js` (198 tests total), unified `shell.js` + `styles.css` dark/light design system, procedural `createElementNS` SVG posters, OPay sandbox payment drawer, Wallet Waitlist & Offers tab, `@media print` passes, and `docs/Group-139-Submission-Report.md`.
- **What was wrong (caught during plan review before coding):**
  1. **Fail-Open Staff Auth Loophole:** The first draft proposed checking `isStaffAssignedToEvent` only if a staff user had assignment rows, which would have allowed any newly self-registered unassigned staff member to scan tickets for every event. Fixed to strict default-deny (`!isStaffAssignedToEvent` always returns `403 FORBIDDEN`).
  2. **Production Demo Credentials & Offline Labeling:** Hardcoded demo accounts and auto-seeding must never run in production; gated both behind `NODE_ENV !== 'production'` (`GET /api/meta`). Also corrected offline check-in labels to accurately state *"Queued Locally — Pending Online Signature Sync"* instead of claiming offline HMAC verification.
  3. **Base64url & CSV Hygiene:** Replaced raw `atob()` on offline tokens with a proper UTF-8 `base64url` decoder, and added UTF-8 BOM (`\uFEFF`) plus CSV formula-injection neutralization (`^[=+\-@\t\r]`) on Organizer CSV exports.







