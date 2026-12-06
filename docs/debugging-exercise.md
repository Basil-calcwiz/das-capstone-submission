# Build 8 Debugging Exercise Write-Up

## Incident 1: Concurrent Double-Cancel Releasing Seats Twice

### 1. Symptom
When an attendee clicked "Cancel" twice rapidly (or two HTTP `POST /api/bookings/:reference/cancel` requests arrived simultaneously), both requests passed `if (booking.status === 'paid')`, refunded the payment gateway twice, and decremented `ticket_tiers.sold` twice—inflating available seats beyond the tier's real capacity.

### 2. Hypothesis
Because there was an `await` (payment gateway refund + repository update) between reading `booking.status` and updating it to `cancelled`/`refunded`, a second concurrent request read the stale `'paid'` status before the first write completed (classic Time-of-Check to Time-of-Use / TOCTOU race condition).

### 3. Minimal Reproduction
A controllable `Clock` (`src/lib/clock.js`) and `test/refunds.test.js` reproduce booking, paying, and attempting repeated cancellations across both the in-memory and SQLite repositories, asserting that `tier.sold` returns to `0` and never underflows or releases seats a second time.

### 4. Root Cause & Fix
Replaced read-then-write status updates with an atomic compare-and-set repository method:
```sql
UPDATE bookings
SET status = ?, cancelled_at = coalesce(?, cancelled_at)
WHERE reference = ? AND status = ?
```
Only the single request where `changes === 1` proceeds to issue the refund, call `releaseSeats(tierId, quantity)`, and trigger `waitlistService.offerNextSeats(tierId)`. Every racing request gets `INVALID_STATE` / `INVALID_TRANSITION`.

---

## Incident 2: 29-Second Hold Expiry Dead Zone (`BOOKING_EXPIRED`)

### 1. Symptom
Scheduling `runMaintenanceJob` on a 30-second `setInterval` left up to a 29-second window after a 10-minute seat hold expired where an attendee could still submit `POST /api/bookings/:reference/pay` and succeed—or receive `INVALID_TRANSITION` instead of `BOOKING_EXPIRED`.

### 2. Root Cause & Fix
Implemented a **Lazy Expiry + Interval Hybrid**:
- `bookingService.pay()` explicitly checks `now() > createdAt + holdTimeSeconds` before charging, atomically cancels the expired hold, releases seats to the waitlist, and throws `DomainError('BOOKING_EXPIRED', ...)`.
- `book()` and `GET /api/events/:id` also trigger `expireStaleHolds()` lazily, while `server.js` runs `runMaintenanceJob` every 30s in the background.
- Verified in `test/hardening.test.js` by advancing `Clock` 11 minutes without triggering the interval and confirming `POST /pay` immediately returns HTTP `409 BOOKING_EXPIRED` and frees the seat.
