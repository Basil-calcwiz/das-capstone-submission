# Event Ticketing and Booking Platform (PulseTix)
## Course Capstone Project Submission Report

---

### Cover Page

| Field | Details |
|---|---|
| **Programme** | Software Development (Frontend and Backend) — Cohort 1 |
| **Group** | **Group 139** |
| **Project Title** | **PulseTix — Event Ticketing and Booking Platform** |
| **Submission Date** | December 6, 2026 |
| **Group Leader (Hands In)** | **Basil Nyerhovwo** (`basilnyerhovwo220@gmail.com`) |
| **GitHub Repository** | [https://github.com/Basil-calcwiz/das-capstone-submission](https://github.com/Basil-calcwiz/das-capstone-submission) |

#### Group 139 Participating Members (20 Members)

| # | Name | Email | Role |
|---|---|---|---|
| 1 | **Basil Nyerhovwo** | `basilnyerhovwo220@gmail.com` | **Group Leader (Hands In)** |
| 2 | Adukwu Reuben | `adukwudegreat@gmail.com` | Group Member |
| 3 | Akinpelumi God's Own Kolade | `akinpelumik6@gmail.com` | Group Member |
| 4 | Boyo David Temitope | `boyodavid86@gmail.com` | Group Member |
| 5 | Daniel NSHIMIYIMANA | `daniel.nshimiyimana20@gmail.com` | Group Member |
| 6 | Danjuma Zomi | `z.danjuma@gmail.com` | Group Member |
| 7 | dorcasmedia91 | `dorcasmedia91@gmail.com` | Group Member |
| 8 | Eugene Light | `eugenelight060@gmail.com` | Group Member |
| 9 | Igboke Alo igboke | `igbokealodavid@gmail.com` | Group Member |
| 10 | John | `johnayomide2008@gmail.com` | Group Member |
| 11 | KEHINDE FORTUNE FERANMI | `ffkenny14@gmail.com` | Group Member |
| 12 | Mofesolamisi | `mofesolamisielu@gmail.com` | Group Member |
| 13 | Oiza Okomayin | `rayoizil8@gmail.com` | Group Member |
| 14 | Olawale | `olawaleamodu6@gmail.com` | Group Member |
| 15 | Oluwatoyin Mercy Odesanmi | `odesanmimercy@gmail.com` | Group Member |
| 16 | Opeyemi Adewale | `colourworld235@gmail.com` | Group Member |
| 17 | Samuel Ajayi | `sammycrest97@gmail.com` | Group Member |
| 18 | Testimony Ajibola Alabi | `mylifeisiimportant@gmail.com` | Group Member |
| 19 | Usman Olasunkanmi | `olasukanmiusman@gmail.com` | Group Member |
| 20 | Victor Uzoma Richard | `vurichard7@gmail.com` | Group Member |

---

### 1. Executive Summary
PulseTix is a full-stack Event Ticketing and Booking platform built progressively across **Builds 1 through 9** using **zero external runtime dependencies** (Node.js 22.13+, `node:http`, `node:sqlite`, `node:crypto`, `node:test`, and vanilla ES Modules).

It solves the three hard backend engineering problems at the heart of ticketing platforms:
1. **Overselling Prevention (Build 5 / S08):** Uses a single atomic SQLite `UPDATE ... WHERE sold + ? <= capacity` statement backed by `CHECK` constraints, proven under 50 simultaneous requests (`npm run oversell` & `test/oversell.test.js`).
2. **Time-Based Refund Policy & Exact-Once Seat Release (Build 8 / S09–S10):** Whole-kobo/cent integer math (`Math.floor`), exact boundary rules (`>=7d` 100%, `>=2d` 50%, `<2d` 0%, `EVENT_STARTED`), atomic compare-and-set status transitions, and a lazy+interval hold-expiry hybrid (`BOOKING_EXPIRED`).
3. **Fair FIFO Waitlist with Timed Offers (Build 8 / S11–S12):** First-come-first-served waitlist queue with 10-minute seat holds, queue position visibility (`#1 in line`), and automatic rollover on expiration.

### 2. Security, Roles & Nigerian Market Enhancements (Build 9)
- **Three Strictly Enforced Roles:**
  - **Organizer:** Creates, edits (`PATCH /api/events/:id`), publishes/unpublishes events & tiers, assigns door staff, inspects bookings & revenue strictly for their own events, and exports Excel-safe UTF-8 CSV reports (UTF-8 BOM + formula-injection neutralization).
  - **Attendee:** Searches/filters/sorts events, reserves tickets with a live 10-minute hold countdown, completes simulated Nigerian checkout (Verve, Dynamic Bank Transfer, USSD, Card), views printable HMAC-SHA256 signed QR passes, shares passes on WhatsApp, joins waitlists, and cancels with a live refund preview modal.
  - **Door Staff:** Default-deny event-scoped QR check-in (paste or native `BarcodeDetector` camera scanner), atomic single-entry duplicate defense (`DUPLICATE_SCAN`), and offline venue mode queuing with batch sync (`POST /api/checkin/batch`).
- **Automated Verification & Documentation:** **198 passing tests** (`npm test`) across memory and SQLite repositories + GitHub Actions CI (`.github/workflows/ci.yml`), interactive OpenAPI 3.1 docs (`/docs`), `docs/security-checklist.md`, `docs/debugging-exercise.md`, and `docs/ai-log.md`.

### 3. Quick Local Evaluation Instructions
```bash
git clone https://github.com/Basil-calcwiz/das-capstone-submission.git
cd das-capstone-submission
npm test          # Runs all 198 unit, integration, concurrency & security tests
npm run seed      # Seeds 5 virtual demo accounts + Nigerian events into SQLite
npm start         # Launches http://localhost:3000
```
**Local Dev Demo Accounts (Password: `Password123!`, automatically disabled in `NODE_ENV=production`):**
- **Organizer 1:** `organizer@pulsetix.ng` (Tunde Bakare — Lagos & PH events)
- **Organizer 2:** `amina@pulsetix.ng` (Amina Yusuf — Abuja & Enugu events, for testing cross-organizer `403 FORBIDDEN`)
- **Attendee 1:** `ada@pulsetix.ng` (Adaobi Okafor — Paid QR Passes + Pending Hold)
- **Attendee 2:** `chidi@pulsetix.ng` (Chidi Nwosu — On sold-out waitlist + Abuja pass)
- **Door Staff:** `staff@pulsetix.ng` (Musa Danjuma — Assigned to Lagos gates only)
