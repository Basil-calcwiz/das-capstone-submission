# Event Ticketing and Booking Platform (PulseTix)
## Course Capstone Project Submission Report

> **Note for Group Leader:** Fill in your active Group 139 member names below, copy this document into Google Docs (or export to PDF), upload to Google Drive with **"Anyone with the link can view"**, and paste both your Google Drive link and your public GitHub repository link into the Incubator Hub Portal before **Monday, 7 December 2026, 11:59 PM**.

---

### Cover Page

| Field | Details |
|---|---|
| **Programme** | Software Development (Frontend and Backend) — Cohort 1 |
| **Group** | **Group 139** |
| **Project Title** | **PulseTix — Event Ticketing and Booking Platform** |
| **Submission Date** | December 2026 |
| **GitHub Repository** | *(Paste your public GitHub URL here, e.g. `https://github.com/<username>/das-2026-capstone-project`)* |

#### Active Group Members (Group 139)
1. **Basil Nyerhovwo** — *(Group Leader / Full-Stack Developer)*
2. **[Member 2 Full Name]** — *(Role / Contribution)*
3. **[Member 3 Full Name]** — *(Role / Contribution)*
4. **[Member 4 Full Name]** — *(Role / Contribution)*
*(Add or remove rows as needed so only members who actively participated are listed.)*

---

### 1. Executive Summary
PulseTix is a full-stack Event Ticketing and Booking platform built progressively across **Builds 1 through 9** using **zero external runtime dependencies** (Node.js 22.13+, `node:http`, `node:sqlite`, `node:crypto`, `node:test`, and vanilla ES Modules).

It solves the three hard backend engineering problems at the heart of ticketing platforms:
1. **Overselling Prevention (Build 5 / S08):** Uses a single atomic SQLite `UPDATE ... WHERE sold + ? <= capacity` statement backed by `CHECK` constraints, proven under 50 simultaneous requests (`npm run oversell` & `test/oversell.test.js`).
2. **Time-Based Refund Policy & Exact-Once Seat Release (Build 8 / S09–S10):** Whole-kobo/cent integer math (`Math.floor`), exact boundary rules (`>=7d` 100%, `>=2d` 50%, `<2d` 0%, `EVENT_STARTED`), atomic compare-and-set status transitions, and a lazy+interval hold-expiry hybrid (`BOOKING_EXPIRED`).
3. **Fair FIFO Waitlist with Timed Offers (Build 8 / S11–S12):** First-come-first-served waitlist queue with 10-minute seat holds, queue position visibility (`#1 in line`), and automatic rollover on expiration.

### 2. Security, Roles & Nigerian Market Enhancements (Build 9)
- **Three Strictly Enforced Roles:**
  - **Organizer:** Creates, edits (`PATCH /api/events/:id`), publishes/unpublishes events & tiers, assigns door staff, inspects bookings & revenue strictly for their own events, and exports Excel-safe UTF-8 CSV reports.
  - **Attendee:** Searches/filters/sorts events, reserves tickets with a live 10-minute hold countdown, completes simulated Nigerian checkout (Verve, Dynamic Bank Transfer, USSD, Card), views printable HMAC-SHA256 signed QR passes, shares passes on WhatsApp, joins waitlists, and cancels with a live refund preview modal.
  - **Door Staff:** Default-deny event-scoped QR check-in (paste or native `BarcodeDetector` camera scanner), atomic single-entry duplicate defense (`DUPLICATE_SCAN`), and offline venue mode queuing with batch sync (`POST /api/checkin/batch`).
- **Automated Verification:** **198 passing tests** (`npm test`) across memory and SQLite repositories + GitHub Actions CI (`.github/workflows/ci.yml`), interactive OpenAPI 3.1 docs (`/docs`), `docs/security-checklist.md`, `docs/debugging-exercise.md`, and `docs/ai-log.md`.

### 3. Quick Local Evaluation Instructions
```bash
git clone <your-repo-url>
cd das-2026-capstone-project
npm test          # Runs all 198 unit, integration, concurrency & security tests
npm run seed      # Seeds 5 virtual demo accounts + Nigerian events into SQLite
npm start         # Launches http://localhost:3000
```
**Local Dev Demo Accounts (Password: `Password123!`, automatically disabled in `NODE_ENV=production`):**
- **Organizer 1:** `organizer@pulsetix.ng` (Tunde Bakare — Lagos & PH events)
- **Organizer 2:** `amina@pulsetix.ng` (Amina Yusuf — Abuja & Enugu events, for testing cross-organizer `403 FORBIDDEN`)
- **Attendee 1:** `ada@pulsetix.ng` (Adaobi Okafor — Paid QR Passes ready to scan or refund)
- **Attendee 2:** `chidi@pulsetix.ng` (Chidi Nwosu — On sold-out waitlist)
- **Door Staff:** `staff@pulsetix.ng` (Musa Danjuma — Assigned to Lagos gates)

---

### 4. Incubator Hub Portal Submission Checklist
- [ ] Fill in all active Group 139 member names above.
- [ ] Export/copy this report to **Google Docs** or **PDF** in Google Drive.
- [ ] Set the Google Drive link sharing to **"Anyone with the link can view"**.
- [ ] Confirm your GitHub repository is **Public** and `main` has a green GitHub Actions CI checkmark.
- [ ] Submit **Link 1 (Google Drive link)** and **Link 2 (GitHub repo link)** on the Incubator Hub Portal before **Monday, 7 December 2026, 11:59 PM**.
