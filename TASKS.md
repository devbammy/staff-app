# TASKS.md: StarTech Staff → full HRIS upgrade

This is the working backlog for the session-to-session upgrade. Bug details and fix notes are in [`docs/AUDIT.md`](docs/AUDIT.md), and the target design is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

**Status keys:** `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked (say why)
**Rules:** work top-down. Finish a phase's "exit criteria" before starting the next phase. Tick boxes in the same commit as the work, and add the date and commit hash to `## Log`.

---

## Phase 0: Emergency (security and money). Do this before anything else.

- [x] **SEC-01** Deleted `client/src/assets/twilio_2FA_recovery_code.txt` from the tree (21a3859). **Closed by the owner (2026-11-12):** Twilio was never used in this project, so no codes need regenerating and the history purge isn't needed.
- [x] **SEC-02** Untrack `client/.env`, harden both `.gitignore` files, and commit the `.env.example` files. (21a3859)
- [ ] Rotate `JWT_SECRET`, `ADMIN_PASSWORD`, and the Cloudinary keys if anyone outside the core team ever had repo access.
- [x] **BUG-01** Send geolocation on clock-in (`StaffHeader.jsx` → `api/staff.js`). (b1c7a29)
- [x] **BUG-02** Fix `lateStart` (`20:15` → `08:15` UTC) and set `present` for on-time arrivals. (d552d6d)
- [x] **BUG-03** Add `leave` to the Attendance enum. Isolate errors for each staff member in `autoAbsentJob`. (ca01331)
- [x] **BUG-11** Add `location`, `isLocationValid`, and `salaryDeducted` to the Attendance schema. (ca01331)
- [x] ~~Query production for wrongful `absent` records and ₦500 deductions.~~ **Not needed (owner, 2026-11-12):** the current database is a development database, and the owner will point production at a new database before deploying.
- [x] **SEC-03** Leave apply uses `req.staff.id`. New route `POST /leave/apply`; the old `/:id/apply` path stays as an alias that ignores the param. (493a72a)
- [x] **SEC-04** Payroll read is scoped to the current user (`/payroll/me`). The legacy `/:staffId` route returns 403 unless the ID is the caller's. (1a027b6)
- [x] **SEC-05** Tickets get ownership checks, and the server sets `senderRole`. (f5646c5)

**Exit criteria:** staff can clock in. No staff member can read or write another staff member's data. No secrets remain in the repo or its history.

## Phase 1: Stabilize (fix the remaining audited bugs)

### Test harness (pulled forward from Phase 2 because Phase 1 changes money logic)
- [x] Vitest + Supertest + in-memory MongoDB on the server. `app.js` (pure app) is split from `server.js` (DB, cron, listen). `npm test` in `server/` runs 70 tests. (9ae0aa6 and later)

### Backend
- [x] BUG-04, BUG-05: payroll sums that month's `SalaryHistory`, stores `totalDeductions` plus a `deductionBreakdown` snapshot, and validates `YYYY-MM`. `Staff.deductions` is deprecated and no longer written or reset. `GET /payroll/me/deductions` added. (f537afa)
- [x] BUG-06: split the staff and admin ticket reply routes. Admin replies now use `PUT /tickets/admin/reply/:ticketId`. (f5646c5)
- [x] BUG-07, BUG-19: `Task.assignedById` records the team lead; `assignedBy` stays the role string, so **no migration was needed**. Team leads can edit any task in their department. (00d3359)
- [x] BUG-08: the dead `/tasks/teamlead/*` routes are deleted. (00d3359)
- [x] BUG-09, BUG-10: `server/lib/time.js` (Africa/Lagos) and `server/config/attendancePolicy.js` (opens 08:30, late from 09:15, closes 09:30, absent job 10:00). The server and UI now share one window. The cron jobs run with `timezone: 'Africa/Lagos'`. (8951b01)
- [x] BUG-12: the reviewer's email and time are recorded. Approval converts past absences to leave and reverses the absence penalties, except in months whose payroll is already generated (those are reported as `lockedMonths`). Decisions are final. (e7b4459)
- [x] BUG-13: leave types and dates are validated. No backdating, except sick and emergency leave (up to 14 days). There is a maximum request length (`config/leavePolicy.js`). Checking against leave balances moves to Phase 3.3. (e7b4459)
- [x] BUG-14, BUG-15, BUG-17: `services/departmentService.js`: one department per person, the team lead is always a member, a manager leads at most one department, and both sides stay in sync. (3080c5a)
- [x] BUG-16: delete now deactivates (`status: 'terminated'`). Records are kept; login and sessions are blocked; the person is hidden from lists and jobs. `PATCH /admin/reactivate-staff/:id` added. (3080c5a)
- [x] BUG-18, BUG-21, BUG-22, BUG-23. (00d3359, 8951b01)
- [x] BUG-20: the auto-absent job skips admin rows, terminated staff and same-day late hires, and loads leaves in one query (8951b01). Holidays were added in Phase 3.2.
- [x] SEC-08, SEC-09: `POST /admin/logout`; cookies are cleared with matching options; staff logout works without a valid session. (3153891)
- [x] SEC-10, SEC-11: a zod `validate()` middleware on every write endpoint strips unknown fields. Staff can't set their own department, and a password change needs the current password. (00d3359, 3080c5a, e7b4459, 3153891)
- [x] SEC-13, SEC-16: helmet, a login rate limit, a 100kb body limit, a JSON 404 and a central error handler; CORS origins come from env. (3153891)
- [x] SEC-14, SEC-15: `isStaff` checks the current DB role and blocks terminated staff; only recipients can mark notifications read. (3080c5a)
- [x] Also fixed: NoSQL operator injection on both logins; `updateStaff` returned the password hash. (3080c5a, 3153891)

### Frontend
- [x] UI-01: every user action shows the server's error instead of fake success or silence. Fixed three crashes found along the way (`setError`/`toast`/`err` undefined). Lint is clean. (5a79b84 and earlier) **Remaining:** some read-only list fetches still show an empty list on failure with no toast. They get replaced in Phase 2's TanStack Query migration.
- [x] UI-02: data providers are mounted inside the admin and manager routes. (04ce482)
- [x] UI-03 to UI-10. (3153891, 04ce482, f537afa, 3080c5a, 8951b01)
- [x] The unused `@reduxjs/toolkit`, `react-redux` and `react-hot-toast` packages are removed. (5a79b84)
- [x] Also fixed: the staff payroll "Amount Paid" column always showed ₦0, and the profile showed invented values ("Frontend Developer", "Product"). (f537afa, 3080c5a)

### Deferred from AUDIT §1–4 (with where they go)
- SEC-06 (real admin accounts) and SEC-07 (no tokens in `localStorage`, `/auth/me`) → Phase 2 auth rebuild. The login response still returns the token so the current client keeps working.
- SEC-12 (spoofable geofence) → Phase 3.2 (IP allow-list or QR kiosk).
- UI-11 (landing page marketing claims): **owner's call** on the copy, so it was left as is. UI-12 (accessibility of clickable `div`s, `window.confirm`) → Phase 2 design system.

**Exit criteria:** every finding in AUDIT §1–4 is closed or deliberately deferred, with a note. ✅ Met. The two owner-only Phase 0 items were closed by the owner on 2026-11-12: Twilio was unused, and the database is development only.

## Phase 2: Foundation (make it safe to grow)

> **Decisions taken 2026-11-11** (details in `docs/DECISIONS.md`): stay on MongoDB · single company now, tenant-ready for multi-company later · TypeScript everywhere · complete UI overhaul (Tailwind v4 + Radix/shadcn-style components + TanStack Query) · Render free tier stays · Resend later (log-only email until the key is set).
>
> **Order:** 2A (server foundation) comes first, so the new UI in 2B is built against the final auth and API shapes instead of being rewired twice.

### 2A: Server foundation
- [x] **TypeScript server** (D1): done (4577c27). Lint and Prettier added (7bb1592, ace242e). every file converted, `strict` on, run with `tsx` (no build step, so no Render change), `npm run typecheck`. Typed models, typed `req.staff`/`req.admin`, typed services.
- [x] Shared `AppError` + `respondWithError` (`lib/errors.ts`). Services throw `AppError`. (4577c27, 7bb1592)
- [x] **Tenant-ready data** (D5): done (8f56a8a). Production will start on a new database, so every row gets the field at creation and no backfill is needed. The script stays for any old database. `Organization` model, an `organization` field on every top-level collection through one plugin, a default org, and a backfill migration script (dry-run first; **run on production only with owner sign-off**).
- [x] **Transactions where money moves** (D2): done (31b25d7). payroll generation and leave reconciliation run in a session when the DB supports it; tests use an in-memory replica set.
- [x] **Auth rebuild:** (9545431), except the two items noted below
  - [x] One `User`-style identity for admins and staff, with an RBAC permissions matrix (super_admin, hr_admin, finance, manager, employee, intern). The env-based admin becomes a seeded super_admin account.
  - [x] An httpOnly cookie only, plus `GET /auth/me`, in `/api/auth/*`. The legacy logins, token cookies and deprecated aliases were removed with the old UI (7d27392, closes SEC-07).
  - [x] Password policy, forced change on first login, and password reset by email (works once Resend is configured; logs the link until then).
  - [x] Account lockout after repeated failures (rate limiting is done).
  - [x] Optional TOTP 2FA for admin roles. **Done in Phase 4** (security pass): it adds a second login step, so it's designed together with the new login screens.
- [x] **Email service** (D4): done (9545431). a provider interface with a log-only default and a Resend provider enabled by `RESEND_API_KEY`.
- [x] **Audit log:** done (658970b). Covers staff, departments, payroll, leave, reviews, deductions, settings and auth events. who changed what and when, for every HR or money write. Append-only, with an admin API to filter it.
- [x] **Pagination, sorting and filtering** (972f6e7): opt-in `?page&limit` adds `meta` next to the existing keys, plus search, sort and status filters on the main lists. *Decision:* responses stay resource-keyed (`{ success, staff, meta }`) instead of a `{ data }` envelope, so the current UI keeps working.
- [x] **Settings collection:** done (e3be0db). Multi-office geofences too. attendance windows, penalties, office geofences and leave rules, editable by HR, replacing the constants in `config/*Policy.js`.
- [x] **Jobs on the free tier** (D3): done (e3be0db). a boot-time catch-up for missed absent and weekend runs, plus a run lock so two overlapping runs can't double-process.
- [x] Observability: done (1d1dcd9). structured logs (pino) and a `/api/health` endpoint that checks the database. Sentry is optional later.
- [x] Server ESLint + Prettier; a root `package.json` with forwarding scripts (no npm workspaces, to keep the separate Vercel and Render installs) (`dev`, `test`, `lint`, `typecheck`).
- [x] **CI** (GitHub Actions): done (bd8cc26). typecheck, lint, test and build for both apps on every PR. Committed now; it starts running once the branch is pushed.

### 2B: UI overhaul (D6)
- [x] **Design direction:** `docs/DESIGN.md` (adire indigo, Schibsted Grotesk, Day Ribbon as the signature element, lists rather than card grids, light and dark themes). **Approved by the owner** on the shell, sign-in, staff Today and admin Overview.
- [x] **Client foundation:** TypeScript (strict), Tailwind v4 tokens, Radix-based primitives in `src/components/ui`, TanStack Query, React Hook Form + zod, lazy routes with vendor chunks, and a typed fetch client on the session cookie. *Not done:* generating client types from the server's zod schemas. Types are hand-written in `src/lib/types.ts`; revisit if they drift.
- [x] **App shell:** done. collapsible sidebar, top bar, command palette (⌘K), notification centre, responsive mobile navigation and a role-aware menu.
- [x] **Screens rebuilt** (c63619c and earlier): auth (one sign-in for everyone, forgot and reset password, forced change) · staff (Today with clock-in, attendance, tasks, leave, pay, reviews, help desk, reports, policies, announcements, profile) · team lead (overview, team tasks, notices) · admin (overview, people, departments, attendance, tasks, leave, payroll and salary history, reviews, help desk, reports, announcements, insights, audit log, settings). Old URLs such as `/staff/login` redirect. A tour of all 33 routes as staff, team lead, HR and finance ran with no errors.
- [x] Accessibility basics (UI-12): real buttons and links, visible focus, labelled fields, Radix dialogs (`ConfirmDialog`) in place of `window.confirm`, and keyboard support for the command palette and menus. A full audit comes in Phase 4.
- [x] Client tests (821b823, 91fe747): Vitest + Testing Library on core flows (sign-in, clock-in with location, leave date validation, payroll generate, Lagos time formatting, Day Ribbon labels). These run in CI.
- [x] Old UI removed (9c36319): SCSS modules, iconsax, Chart.js, axios and every legacy page.
- [x] Landing page (UI-11): the marketing page with unverified claims is gone. `/` goes to sign-in, or to the person's home when signed in. If the owner wants a public page later, they approve the copy.
- [x] SEC-07 closed (7d27392): the server accepts only the session cookie. **Release note:** deploy the server and client together, because the old client cannot sign in to the new server.

**Exit criteria:** CI is green, both apps are TypeScript, RBAC and the audit log are live, every screen runs on the new UI, and the old UI code is gone.

## Phase 3: HR modules (what makes it a full HRIS)

Each module ships with: model, migrations, API, validation, tests, UI, permissions, and audit logging.

### 3.1 Core HR / Employee records
- [x] Full employee profile: personal details, emergency contacts, next of kin, bank details (encrypted at rest), pension PFA and RSA PIN, tax ID, NHF. `EmployeeProfile`; identifiers use AES-256-GCM (`FIELD_ENCRYPTION_KEY`), are masked by default, and are revealed only with `staff:sensitive` (HR, finance). Every reveal is audited. **Owner:** set `FIELD_ENCRYPTION_KEY` on Render before deploying.
- [x] Employment details: job title, grade or level, employment type (full-time, contract, SIWES/intern, part-time), start date, probation end, reporting line (`managerId`), work location.
- [x] Employment lifecycle: probation → confirmed → promoted, transferred, suspended → exit. Keep a dated history. `EmploymentEvent`, one transaction per change. Suspended staff can’t clock in and get no automatic absences. *Not yet:* future-dated changes (record them on the day).
- [x] Org chart, generated from reporting lines (`/directory` for everyone; falls back to the department team lead).
- [x] Document vault on Cloudinary or S3 (private `authenticated` uploads with 5-minute signed links; `documents:manage`): offer letter, ID, certificates, signed policies. Include expiry tracking and per-role visibility.
- [x] Employee self-service: update personal fields through an approval request handled by HR.
- [x] Bulk import and export (CSV or XLSX). Import checks every row and is all-or-nothing (up to 500 rows). Export neutralises spreadsheet formulas.

### 3.2 Attendance and time
- [x] Shifts and work schedules (per department or per person), including remote and hybrid days. `WorkSchedule` with office, remote or off for each weekday; precedence is person, then department, then the standard week in Settings. Day shifts only. One day plan (`services/scheduleService.ts`) drives clock-in, absences, rest days and penalties.
- [x] Several office geofences, IP allow-listing, and an optional QR kiosk check-in. Clock-in method in Settings: location, network, either, or both. A reception kiosk shows a 30-second HMAC QR code and works with any method (closes SEC-12).
- [x] Public holiday calendar (Nigeria, editable). One click adds the fixed holidays plus Good Friday and Easter Monday. Eid and Mawlid are added by hand once announced. A holiday added after the day clears that day’s absences and reverses the penalties, except in months with payroll.
- [x] Missed clock-out handling with auto-close plus a flag (closed at the scheduled end the next morning, flagged `autoClockedOut`).
- [x] Attendance correction requests: staff submit, the manager or HR approves, and every change is audited. Approval rewrites the day and adds or reverses the late and absence penalties in one transaction. Days in months with payroll are refused.
- [x] Overtime tracking: minutes past the scheduled end, above a threshold set in Settings, are approved by the team lead or HR. Paying overtime belongs to 3.4.
- [x] Timesheets for contract or hourly staff (contract and part-time employment types), prefilled from clock-ins. Weekly drafts are submitted and then approved or sent back.

### 3.3 Leave management
- [x] Leave policies per type: entitlement, accrual (monthly or yearly), carry-over cap, eligibility after probation, gender-specific types (maternity and paternity, per Nigerian Labour Act guidance). `LeavePolicy` is HR-editable, with defaults for annual, sick, casual, emergency, maternity, paternity and unpaid leave; carried days can lapse in a chosen month, and some types need a document.
- [x] Leave balance ledger: accrual, usage, adjustments, and expiry. `LeaveLedger` is append-only with idempotent keys. Balances start from the "balances start" year in Settings (default 2026), so pre-system history isn’t invented; HR enters opening carry-over as an adjustment. Future-dated requests count what will have accrued by then.
- [x] Multi-level approval: line manager → HR. HR can decide at either step; people without a line manager go straight to HR. HR approval books the days and reconciles past absences.
- [x] Working-day calculation that excludes weekends and holidays (using each person’s schedule from 3.2; maternity counts calendar days).
- [x] Team leave calendar and clash warnings (staff see their department without leave types; team leads and HR see types).
- [x] Cancellation and recall flows: staff cancel pending or not-yet-started leave; team lead or HR ends leave early. Unused days go back to the balance.
- [x] Attachments, such as a sick note (private storage, signed links, visible to the person, their line manager and HR).

### 3.4 Payroll
- [x] Salary structure: basic, housing, transport, other allowances (`Staff.pay`; gross kept in `Staff.salary`; a default split for people without one; salary changes scale it).
- [x] Statutory deductions, configurable and versioned: PAYE (current Nigerian tax law, **with bands confirmed by an accountant**), pension (employee and employer contributions), NHF, NSITF. `PayrollConfig` defaults follow the Nigeria Tax Act 2025 bands, rent relief, PRA 2014 (8%/10%), NHF 2.5% and NSITF 1%. **No run can be approved until finance confirms a version, recording who checked it. Owner: have the accountant check version 1 before the first real payroll.**
- [x] Other deductions and earnings: lateness and absence penalties (from policy), loans and advances, bonuses, reimbursements. Also unpaid leave (daily rate) and approved overtime (optional). One-off bonuses are taxed once, not annualised.
- [x] Payroll runs: draft → review → approve (finance) → locked. Locked runs can't be edited, only corrected with adjustments. Approval needs a different person from whoever sent it for review. Only approved payroll locks a month for attendance and leave changes.
- [x] Payslips as PDF, emailed to staff and downloadable (pdfkit; emailed with the PDF attached when the run is marked paid; staff only ever see final payslips).
- [x] Bank payment schedule export (CSV or XLSX with full account numbers; needs `staff:sensitive`; audited; flags missing bank details). *Not yet:* bank-specific upload formats or CBN bank codes.
- [x] Payroll reports: by department, statutory remittance summaries (PAYE with TIN and state, pension by PFA with RSA PIN, NHF, NSITF; XLSX download).

### 3.5 Performance
- [x] Review cycles (quarterly, annual or custom) with templates. A cycle goes draft → open → calibration → closed, can be limited to departments, and keeps a copy of its template at launch.
- [x] Goals and OKRs per employee (key results compute progress), managed by the person, their line manager or HR. Goals are shown in the review and snapshotted when the manager sends it.
- [x] Competency ratings (1–5) with self-review, manager review and an overall rating; optional 360 colleague feedback, shown to the person without names.
- [x] Calibration view for HR: stage counts, proposed vs final rating spread, and a final rating per person. Closing a cycle accepts the manager's rating where HR didn't change it.
- [x] Performance improvement plans: objectives, check-ins, extend, and outcome (passed, not passed, cancelled), run by the line manager or HR.
- [x] Task and attendance figures for the review period (tasks done, on time, overdue; days worked, punctuality) are shown to the reviewer and saved with the review. "On time" uses a task's last update, since tasks have no completion date. The Insights recommendations aren't shown in the review.
- [x] The old monthly reviews are kept as "Monthly check-ins" (an HR tab, and in the person's past reviews).

### 3.6 Recruitment and onboarding
- [x] Job requisitions → approval → posting. Team leads (their own department) or HR raise a request; an approver (new `recruitment:approve`: super admin and finance) approves it, never their own; HR posts it internally or on the public careers page (`/careers`, rate limited, honeypot). After approval, budget and headcount are fixed.
- [x] Applicant tracking: pipeline stages (applied, screening, interview, offer, hired, rejected, withdrawn) with history and notes, staff referrals, CVs as private files (signed links, viewing is audited), interview scheduling with emails, and independent scorecards (you see others' after sending yours).
- [x] Offer letter generation: PDF from the offer, emailed on send; HR records accepted, declined or withdrawn.
- [x] Onboarding checklists (HR, IT, manager, buddy, new starter and finance items, with due dates from the start date) and an employee record created from the accepted offer through the normal hire path (employment history, department, probation end). New hires get a 7-day set-password invitation instead of a typed password.
- [x] Offboarding checklists: handover, exit interview (HR only, not copied into the audit log), equipment, access, final pay and recording the exit. Checklist templates are editable. Asset tracking itself comes in 3.8.

### 3.7 Engagement and communication
- [x] Announcements with targeting (everyone, departments or job roles), read receipts and optional "please confirm", pinning, expiry, reminders and withdrawal. Team leads post to the department they lead (this replaces the old team notices). Rebuilt on a new `Announcement` model; the old `Notification` model and endpoints are gone.
- [x] Notification centre: `notify()` writes an in-app item (the header bell) and/or an email per category, following each person's preferences ("approvals" always show in the app). Leave requests and decisions, help desk replies, payslips, reviews, hiring and policies now notify. Password, invitation, payslip PDF and candidate emails still always send.
- [x] Policy acknowledgement: the two PDFs in `client/public` are versioned policies; staff accept the current version, a new version asks again, and HR sees who hasn't and can remind. Accepting every policy ticks the new starter's onboarding item.
- [x] Help desk rebuilt: categories, priority, assignee (help desk agents only), reply and resolution deadlines from Settings → help desk, internal notes, statuses including "waiting on requester", and a requester's reply reopens it.
- [x] Pulse surveys (scale, eNPS, choice, comments) and anonymous feedback with a private follow-up code. Anonymity: participation and answers are stored separately with no time link, results show only above a minimum group size (Settings, at least 3; also per department), and those requests aren't written to the request log. New permission `engagement:manage` (HR).
- [x] Birthdays (day and month only; people can hide theirs) and work anniversaries on Today, with a daily note to the person and their department.

### 3.8 Assets and expenses
- [x] Asset register: equipment with tags (numbered automatically), cost, serial and condition; assign, staff confirm receipt, take back (to stock or repair), lost, found, retired, with full history and a CSV export. Nothing is deleted. New permission `assets:manage` (HR). Leaving checklists show what's still out, and the last return ticks the equipment item.
- [x] Expense claims: lines with receipts (required above an amount in Settings; old or future dates refused), line manager then finance (`payroll:manage`) approval. Finance's approval adds a non-taxable reimbursement `PayItem` to an open payroll month (refused if that month is approved) and recalculates a draft run; locking that run marks the claim paid. Such pay items can't be deleted from the payroll screen.

### 3.9 Reports and analytics
- [x] HR dashboard (Analytics, `reports:read`): headcount at each month end, hires and exits, turnover (voluntary shown), attendance rate and punctuality, leave used against credited, and payroll cost and net pay (only with `payroll:read`; draft months marked as not final). Worked out from existing records, including people who left and came back.
- [x] Department dashboards: today's attendance, each person's month (attendance, late, absent, leave used, open and overdue tasks), who's away this week, and trends. Team leads see the department they lead (Team report); HR sees any.
- [x] Exportable reports (Excel with a sheet per section, and a PDF summary) for the company and each department, and scheduled email reports (weekly or monthly, 07:00 Lagos, sent once per day even after a sleeping server wakes). Recipients must be allowed to see the report, checked when saved and again when sent; pay figures only go out when every recipient can see pay.

**Exit criteria (per module):** end-to-end tests pass, an HR user can complete the main flow without developer help, and permissions are verified.

## Phase 4: Polish and launch
- [x] Security pass: optional TOTP 2FA for admin roles (moved from 2A), dependency audit, and review of npm install scripts held back by `allowScripts`. Two-step sign-in for anyone (authenticator app, encrypted secret, 10 hashed one-use recovery codes, code reuse refused, wrong codes count towards lockout), a super-admin reset for lost phones, and a Settings switch that requires it for admin roles (the person switching it on must have it). Dependencies: axios removed, audit fixes, vitest 5, CI fails on runtime criticals; zod 3 and exceljs advisories accepted and logged (DEP-01, DEP-02). **Owner:** decide whether to switch on “Require two-step sign-in for admin roles” after launch.
- [x] Mobile-first responsive pass. Consider a PWA for clock-in. Every screen checked at 390px and 320px with no sideways scrolling; attendance rows and leave balances reworked for phones. Installable app (manifest, brand icons, a service worker that never caches API data, an offline screen instead of the sign-in redirect). See `docs/ACCESSIBILITY.md`. **Owner:** try “Add to home screen” on a real Android phone and an iPhone.
- [x] Accessibility audit (WCAG 2.2 AA). axe-core on 54 screens in light and dark: 0 violations after fixing amber contrast, the dark sign-in panel, links in text, tab panels, the skip link target, dialog focus return and focus hidden under sticky bars. Report in `docs/ACCESSIBILITY.md`. **Owner:** a real screen reader pass (NVDA, VoiceOver) is still worth doing.
- [x] Performance pass: indexes, query plans, bundle size. Profiled every screen and job on the demo company (`scripts/query-plans.ts`); added indexes on the eight collections that grow daily, with an `explain()` regression test. API responses gzipped. First client load 212 → 183 KB gzipped (sign-in pages load on demand). See `docs/PERFORMANCE.md`.
- [x] Data protection: NDPA (Nigeria Data Protection Act) review, retention policy, data export and deletion requests, encryption of sensitive fields. `docs/DATA-PROTECTION.md` (data map, lawful bases, rights, retention, processors, owner checklist). "Download my data" for everyone and a full export for HR; data requests answered within 30 days (Privacy page); retention settings, a daily job that removes applicants' details, and super-admin anonymising of former employees after 6 years (payroll and attendance kept under a code name). Encryption reviewed; found and fixed the session cookie being written to logs (SEC-17). **Owner:** NDPC registration/DPO check, staff privacy notice, retention periods with a lawyer, processor agreements, rotate `JWT_SECRET` once after deploy.
- [x] Backups and a restore drill. Encrypted, portable backups (`npm run backup`, AES-256-GCM, works on the Atlas free tier), `npm run restore` (empty database only unless `--drop --confirm=<db>`), `npm run verify-restore` (runs the app against the copy and checks the encryption key). Nightly GitHub Actions backup kept 30 days. Drill done on the demo company and repeated by a CI test. See `docs/BACKUPS.md`. **Owner:** add `BACKUP_MONGO_URI` (read-only user) and `BACKUP_PASSPHRASE` secrets, store the passphrase and `FIELD_ENCRYPTION_KEY` offline, decide the Atlas tier, check Cloudinary backups, drill every 3 months.
- [x] User guide for HR and staff. `docs/guides/STAFF-GUIDE.md` (getting started and installing on a phone, clock-in, fixes, leave, pay, expenses, help desk, your data, team leads) and `docs/guides/HR-GUIDE.md` (roles, people, attendance, leave, payroll steps, performance, hiring, assets, engagement, reports, privacy, settings, a monthly routine). Labels checked against the app. **Owner:** share them with staff (or ask for a printable or in-app version).
- [x] Staging environment, a runbook, and a rollback plan. `docs/RUNBOOK.md`: architecture, environments, step-by-step staging setup, release checklist, rollback per layer (Vercel Instant Rollback, Render rollback, data fixes vs restore), incidents (slow server, clock-in down, wrong penalties, lockouts, data breach with the NDPA 72-hour rule), secret rotation, jobs, and the first-launch checklist. Staging safety in code: `EMAIL_REDIRECT_TO` sends every email to one test inbox, `APP_ENV` and the deployed commit in `/api/health`, a visible Staging marker (`VITE_APP_ENV=staging`). **Owner:** create the staging Render service, Vercel project, database and `staging` branch (setup steps in the runbook).

**Exit criteria:** the app is secure, accessible, fast enough on phones, backed up, documented, and has a tested way to release and roll back. ✅ Met in code; the remaining steps need the owner's accounts (listed with **Owner** above and in the runbook's first-launch checklist).

---

## Log
<!-- Newest first. Format: YYYY-MM-DD — what — commit -->
- 2026-11-16: Staff numbers (STO-0001…), profile photos with in-browser cropping, and automatic ID cards: card-size PDF and A4 batch sheets (9 per page, cut marks, mirrored backs), reissue when details change, public QR check page, print → asset register, replacement requests, return address in Settings, NDPA export and anonymising. Docs page updated.
- 2026-11-15: In-app Docs page (`/docs`, `GET /api/docs`): sections filtered on the server by job role, team lead, timesheet and admin permissions; super admins and HR read all. `docs/DEPLOYMENT.md` lists every Render, Vercel and GitHub variable.
- 2026-11-14: Phase 4 complete (all TASKS.md items done): runbook, rollback plan and staging safety switches. Ready for the owner's launch checklist, then push and PR.
- 2026-11-14: Phase 4 user guides for staff and for HR, finance and admins.
- 2026-11-14: Phase 4 backups: encrypted backup, restore and verify scripts, nightly workflow, restore drill (demo + CI test).
- 2026-11-14: Phase 4 data protection: NDPA review, data export, data requests, retention job and anonymising, log redaction fix (SEC-17).
- 2026-11-14: Phase 4 performance pass: indexes from profiling, query-plan test, gzip, smaller first load.
- 2026-11-14: Phase 4 mobile pass, installable app (PWA) and WCAG 2.2 AA audit (0 axe violations on 54 screens in both themes).
- 2026-11-14: Phase 4 security pass: TOTP two-step sign-in with recovery codes, admin reset and an optional admin requirement; dependency audit (axios removed, vitest 5, CI audit gate); install scripts reviewed.
- 2026-11-13: Phase 3.9 Reports and analytics complete (Phase 3 done): HR and department dashboards with accessible charts (table view, dark mode), Excel and PDF exports, scheduled email reports with access checks at send time. 231 server and 46 client tests pass.
- 2026-11-13: Phase 3.8 Assets and expenses complete: asset register with history, staff confirmation and exit returns; expense claims with receipts, two-step approval and payment as untaxed reimbursements through payroll. 225 server and 43 client tests pass.
- 2026-11-13: Phase 3.7 Engagement and communication complete: notification centre with preferences and a header bell, targeted announcements with read receipts and confirmations, versioned policy acknowledgement, rebuilt help desk with deadlines and internal notes, anonymous pulse surveys and feedback, birthdays and anniversaries. Old announcement, team notice and ticket endpoints were replaced (client updated in the same change). 220 server and 40 client tests pass.
- 2026-11-13: Phase 3.6 Recruitment and onboarding complete: requisitions with approval, public careers page, applicant pipeline, interviews and scorecards, PDF offer letters, hire from offer (staff record, onboarding checklist, invitation email), and onboarding and offboarding checklists with an exit interview. New permissions `recruitment:manage` (HR) and `recruitment:approve` (super admin, finance). Also fixed flaky test timeouts in tests that fake Date (d2b5b9e) and a help desk crash in newer Chrome (7bcd821). 209 server and 34 client tests pass.
- 2026-11-12: Phase 3.5 Performance complete: review templates and cycles, self, manager and 360 reviews, HR calibration, goals and OKRs, improvement plans, and task and attendance evidence. API at `/api/performance/*`; screens at Performance (staff), Team performance (team leads), Performance (HR), `/reviews/:id` and `/plans/:id`. 202 server and 29 client tests pass.
- 2026-11-12: Phase 3.4 Payroll complete: salary structures, versioned statutory rules (approval blocked until confirmed), payroll runs with four-eyes approval, penalties, unpaid leave, overtime, loans and one-off items, PDF payslips by email, bank schedule and statutory reports. The old per-person generate and mark-paid endpoints were removed. 193 server and 25 client tests pass.
- 2026-11-12: Phase 3.3 Leave management complete: leave types and policies, balance ledger with accrual, carry-over and expiry, two-step approval, working-day counting, team calendar with clash warnings, cancel and recall, and sick notes. New permission `leave:manage`. 182 server and 22 client tests pass.
- 2026-11-12: Phase 3.2 Attendance and time complete: schedules (remote and hybrid), clock-in by location, office network or reception kiosk QR (SEC-12), Nigerian holidays, missed clock-out auto-close, correction requests with penalty adjustment, overtime approval, and timesheets. New permission `attendance:manage`. 167 server and 20 client tests pass.
- 2026-11-12: Phase 3.1 Core HR complete: employee profiles with encrypted identifiers, employment details and dated lifecycle, change requests, directory and org chart, document vault, alerts, and CSV/XLSX import and export. New permissions `staff:sensitive` and `documents:manage`. 149 server and 12 client tests pass. Commits bf9741a and the next.
- 2026-11-12: Phase 2B (UI overhaul) complete. Every screen rebuilt in the approved design, client tests in CI, old UI deleted, and legacy auth removed from the server (SEC-07). 130 server tests and 8 client tests pass. Phase 2 is done. Commits from the design sign-off to 7d27392.
- 2026-11-11: Phase 2A (server foundation) complete except TOTP 2FA (moved to Phase 4). Strict TypeScript server, RBAC and session auth, audit log, tenant-ready data, transactions, settings, job catch-up, logging, CI. 122 tests. Commits 8791b2b to bd8cc26.
- 2026-11-11: Phase 1 complete on `fix/phase-0-emergency` (local only; push and merge wait until all tasks are done). 70 server tests pass, client lint has 0 errors, and the client build passes. New server modules: `lib/time.js`, `config/attendancePolicy.js`, `config/leavePolicy.js`, `services/{payroll,department,leave}Service.js`, `middleware/{validate,errorHandler}.js`, `validation/*`. New dependencies: zod, helmet, express-rate-limit (runtime); vitest, supertest, mongodb-memory-server (dev). Commits 9ae0aa6 to 5a79b84.
- 2026-11-10: Phase 0 code fixes on branch `fix/phase-0-emergency`: SEC-02, SEC-03, SEC-04, SEC-05, BUG-01, BUG-02, BUG-03, BUG-06, BUG-11. SEC-01 is partly done (file removed; code regeneration and history purge still open). The leave form also no longer shows false success (UI-01, leave page only). Verified: every server route module imports, and the client lint and build pass for the touched files. Not yet verified against a running database.
- 2026-11-10: initial audit. Created TASKS.md, CLAUDE.md, docs/AUDIT.md, docs/ARCHITECTURE.md, docs/DECISIONS.md, the README, and the env examples. No app code changed.
