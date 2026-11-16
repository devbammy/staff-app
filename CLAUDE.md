# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo.

## What this is
StarTech Staff is an internal staff management app for StarTech One (Nigeria, `Africa/Lagos`). It covers attendance with geofenced clock-in, tasks, leave, payroll, reviews, tickets, reports, departments, and announcements. **It is being upgraded into a full HRIS.**

- **Backlog and progress:** [`TASKS.md`](TASKS.md). Read it first in every session and update it as you go.
- **Known bugs:** [`docs/AUDIT.md`](docs/AUDIT.md). Finding IDs (SEC-xx, BUG-xx, UI-xx) are referenced in commits and tasks.
- **Target design:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). **Decisions:** [`docs/DECISIONS.md`](docs/DECISIONS.md) (D1 TypeScript, D2 MongoDB, D3 Render free tier, D4 Resend later, D5 tenant-ready single company, D6 UI overhaul).

## Layout
```
client/   React 19 + Vite (rolldown-vite) + React Router 7 + TypeScript. Deployed on Vercel.
server/   Express 5 + Mongoose 8 + TypeScript (strict, run with tsx) + node-cron + Cloudinary. Deployed on Render.
docs/     Audit, architecture, decisions.
.github/  CI (server: typecheck, lint, format, tests, smoke; client: lint, build).
```
`client/` and `server/` are independent npm projects (separate lockfiles). The root `package.json` only forwards scripts.

## Commands
```bash
npm run check                    # from the root: typecheck + lint + tests + client build + smoke
cd server && npm run dev         # tsx watch server.ts, port 5000 (see ⚠️ below)
cd server && npm test            # vitest + supertest + in-memory MongoDB replica set
cd server && npm run typecheck   # tsc (strict) for app code and tests
cd server && npm run lint && npm run format:check
cd server && npm run smoke       # boots server.ts against in-memory Mongo, checks /api/health
cd server && npm run backup / restore / verify-restore   # see docs/BACKUPS.md (pass URIs explicitly)
cd client && npm run dev         # vite, http://localhost:5173
cd client && npm run lint && npm run build
```

> ⚠️ **`npm run dev`/`npm start` load `server/.env`.** Scheduled jobs (absences, ₦ penalties) run only when `NODE_ENV=production` or `RUN_JOBS=true` (`env.runJobs`), so a local dev server doesn't write them. Startup still seeds the default organization and the bootstrap admin, so point a local `MONGO_URI` at a local or test database.
>
> For UI work, use **`npm run demo`** (in-memory seeded company on **port 5001**; password `Demo-pass1`). Never call port 5000: the owner may have a real dev server there. Tests and smoke always use an in-memory DB. Scripts in `server/scripts/` never read `.env`.

Env templates: `server/.env.example`, `client/.env.example`. **Never commit a real `.env`.** Never read, print, or copy secret files into chat or logs.

## Server conventions (TypeScript)
- `npm start` runs `tsx server.ts`. `server.js` is a shim so a host configured with `node server.js` still works.
- Import paths keep the `.js` extension (NodeNext resolves them to `.ts`).
- `app.ts` builds the Express app with no side effects (tests import it). `server.ts` connects the DB, seeds the default organization and bootstrap admin, starts the jobs and listens.
- **Layers:** `routes → authorize/isStaff → validate(zodSchema) → controller → services/*`. `validate()` replaces `req.body` with the parsed data and strips unknown keys. Schemas live in `validation/*`. Business rules belong in `services/`.
- **Errors:** throw `AppError(message, status)` (`lib/errors.ts`). Controllers catch with `respondWithError(res, error, label)`, which logs internally and never leaks messages. Unknown `/api` routes get a JSON 404.
- **Logging:** use `logger` (`lib/logger.ts`, pino, JSON) and pass errors as `{ err }`. Secrets are redacted.
- **Typing:** `req.staff` / `req.admin` / `req.authVia` are declared in `types/express.d.ts`. Use `req.staff!` after `isStaff`. Shared types live in `types/common.ts` (`Id`, `PopulatedPerson`). Tests use a looser `tests/tsconfig.json`.
- **Don't write code through shell heredocs or `node -e` strings.** They have silently corrupted regex backslashes twice. Use the editor or a script file.

## How the system works
- **Identity and access.** Everyone is a `Staff` account.
  - `role` is the job role: `staff | manager | siwes`, plus legacy `admin` for the seeded system admin.
  - `adminRole` (`super_admin | hr_admin | finance | null`) grants admin-panel access. The permission matrix is in `lib/permissions.ts`.
  - Admin routes use `authorize('<permission>')` (`middleware/auth.ts`). `isStaff` = any signed-in account. `isTeamLead` = role `manager`.
  - On first boot, `ADMIN_EMAIL`/`ADMIN_PASSWORD` are turned into a real `super_admin` account. Env values are not used for login after that.
- **Sessions.** `/api/auth/*` (login, me, logout, change-password, forgot-password, reset-password) is the only way to sign in. It uses one httpOnly `session` cookie (JWT `{ sub, typ: 'session' }`), and no tokens appear in bodies or headers. The old `staffToken`/`adminToken` logins were removed (SEC-07); logout still expires those cookies.
  - In tests, use `staffCookie(staff)` and `adminCookie()` from `tests/helpers.ts`. `tests/setup.ts` seeds a super admin (`TEST_ADMIN_ID`) before each test.
  - Lockout: 5 failures → 15 minutes.
  - A password change revokes older sessions (`passwordChangedAt` vs JWT `iat`).
  - Two-step sign-in (Phase 4, `services/twoFactorService.ts`, `lib/totp.ts`): with `twoFactorEnabled`, login sets a 5-minute `two_factor` challenge cookie instead of a session, and `POST /api/auth/2fa/verify` finishes it. When `settings.security.require2faForAdmins` is on, `authorize` returns `403 TWO_FACTOR_SETUP_REQUIRED` to admins without it.
  - `mustChangePassword` blocks new-UI sessions with `403 PASSWORD_CHANGE_REQUIRED` until changed.
- **Time:** use `lib/time.ts` for every business date. A work date is stored as **UTC midnight of the Lagos calendar day** (`workDateOf`, `lagosTimeOn`, `parseWorkDate`, `parseMonthKey`).
- **Settings:** attendance windows (HH:MM Lagos), penalties, office geofences (several allowed) and leave rules come from `services/settingsService.ts` (`getSettings()`, 30s cache, `DEFAULT_SETTINGS`). They are editable at `GET/PUT /api/admin/settings`. Don't hard-code policy values.
- **Departments:** `Staff.department` is the source of truth and `Department.members` mirrors it. Change membership only through `services/departmentService.ts`.
- **Money:**
  - Penalties go to `SalaryHistory` via `utils/salaryDeduction.ts`, idempotent per staff, day and reason.
  - Payroll runs (`services/payrollRunService.ts`): draft → review → approved (by someone else, with confirmed rules) → locked (paid). The arithmetic is in `services/payrollCalc.ts` (pure, unit-tested); statutory rules are versioned in `PayrollConfig` (`services/payrollConfigService.ts`). Payslips are `Payroll` rows with `run`; `locked` means final.
  - A month is "locked" for attendance and leave money changes only when that person's payslip is final (`isMonthLocked`). Draft runs are recalculated instead.
  - Corrections after approval: a `PayItem` in a later month. Never edit a locked payslip.
  - Leave approval (`services/leaveService.ts`, in a transaction) reverses absence penalties unless that month's payroll is final.
  - `lib/transactions.ts` `withTransaction()` falls back to plain writes on standalone Mongo.
- **Audit:** `services/auditService.ts` `recordAudit(req, { action, entity, before, after })` stores changed fields only, with secrets redacted. **Every HR, money or security write must be audited**, inside the same transaction when there is one. The log is append-only, and `GET /api/admin/audit-logs` reads it.
- **Jobs (free tier):** `utils/autoAbsentJob.ts` ticks every 10 minutes on weekdays and on boot. `cronJobs/autoWeekendMark.ts` runs hourly on weekends and on boot. `lib/jobs.ts` `runOnce(job, day)` makes each day run once, so missed runs are caught up when the instance wakes.
- **Tenancy (D5):** every top-level model has `organization` (via `models/plugins/tenant.ts`, defaulting to `DEFAULT_ORGANIZATION_ID`). Queries aren't scoped yet. Apply `tenantPlugin` to every new top-level model.
- **Core HR (3.1):** `/api/people/*` (`routes/peopleRoutes.ts`).
  - Current employment values live on `Staff` (jobTitle, grade, employmentType, startDate, probationEndDate, employmentStage, manager, workLocation).
  - Dated changes go only through `services/employmentService.applyEmploymentEvent`, which also handles deactivate (exited) and reactivate (rejoined).
  - Personal and statutory data lives in `EmployeeProfile`. Use `services/profileService.ts` (encryptInput, presentProfile, auditView) and never log or audit plain identifiers.
  - `FIELD_ENCRYPTION_KEY` must never change once data exists.
  - Document files go through `lib/storage.ts` (mocked in tests).
- **Attendance and time (3.2):**
  - Ask `services/scheduleService.planFor/plansFor` what a day is for someone: work (office or remote), rest or holiday, plus their window. Never check weekends by hand.
  - Clock-in proof: location, office network (`lib/network.ts`) or a reception kiosk code (`services/kioskService.ts`, device header `X-Kiosk-Token`).
  - Penalty changes outside the jobs (corrections, retroactive holidays) go through `services/attendanceService.ts`, in a transaction. Refuse when that month's payroll exists.
  - Approvals (corrections, overtime, timesheets): HR (`attendance:manage`) for everyone, team leads for their reports (`canApproveFor`).
- **Leave (3.3):**
  - Types and rules live in `LeavePolicy` (`services/leavePolicyService.ts`, defaults seeded on first use). `Leave.leaveType` stores the policy `code`.
  - Balances are the append-only `LeaveLedger`; `services/leaveBalanceService.ts` writes accruals, carry-over and expiry with idempotent keys. Never edit ledger rows; add an adjustment.
  - Requests go through `services/leaveRequestService.ts`: `checkRequest` (eligibility, working days via `planRange`, balance, document), `decideLeave` (line manager, then HR), `cancelLeave` and `recallLeave`.
- **Performance (3.5):** `/api/performance/*`, `services/performanceService.ts`, `controllers/appraisalController.ts`.
  - Templates (`ReviewTemplate`) are copied into a `ReviewCycle` at launch (`templateSnapshot`). Launch creates one `Appraisal` per active person, and the manager is fixed then (`lineManagerOf`).
  - An appraisal goes self → manager → calibration → done. `roleIn(req, appraisal)` decides what each viewer gets (self, manager, hr, peer), and `presentAppraisal` hides the manager review, final rating and peer names from the person until it's done.
  - HR is `reviews:manage`. Goals belong to the person, their line manager or HR (`canManageGoalsOf`). PIPs are run by the line manager or HR (`canRunPip`).
  - The legacy `PerformanceReview` (`/api/review/*`) remains as "monthly check-ins".
- **Recruitment and onboarding (3.6):** `/api/recruitment/*` (`services/recruitmentService.ts`, `services/checklistService.ts`) and the public `/api/careers/*` (no sign-in, rate limited, honeypot).
  - Requisition: draft → pending → approved → open → filled/closed. Approvers have `recruitment:approve` and never approve their own. Team leads raise requests for the department they lead and run their pipeline as hiring manager.
  - Hire only through `hireFromOffer` (accepted offer → Staff via `recordHire`, department, onboarding checklist, then a set-password invite from `authService.issuePasswordLink`). It hires once per offer.
  - Checklist items have an owner (`hr|it|manager|buddy|employee|finance`); `canTick` decides who ticks. The exit interview is HR-only and never audited in full. Fields may be populated, so compare ids with `idOf`.
- **Engagement and communication (3.7):** `controllers/commsController.ts`, routes `/api/notifications` (inbox, preferences), `/api/announcements`, `/api/policies`, `/api/tickets`, `/api/engagement` (surveys, feedback, celebrations).
  - Tell people things with `services/notifyService.notify(staffIds, { category, title, body, link })`. It follows each person's preferences and never throws. Use `inAppOnly` when the real thing is emailed separately. Only must-arrive emails (passwords, invitations, payslip PDFs, candidates) call `sendEmail` directly.
  - Announcements resolve their audience into `recipients` when posted; read receipts and confirmations count against that list.
  - Help desk deadlines come from `getSettings().helpdesk.sla` (calendar hours from when the ticket was raised). Internal notes are stripped for requesters in `presentTicket`.
  - Anonymity is a hard rule: `SurveyResponse` and `Feedback` never store a person or a time (day only), results respect `minSurveyResponses`, and `/api/engagement/feedback*` and survey answers are excluded from the request log in `app.ts`. Don't audit them with `req`.
- **Assets and expenses (3.8):** `/api/assets` (`services/assetService.ts`) and `/api/expenses` (`services/expenseService.ts`).
  - Assets are never deleted; every change appends to `history`. HR has `assets:manage`. Returning someone's last item ticks their open offboarding "return equipment" item.
  - Expense claims: draft → pending (stage manager, then finance) → approved → paid. Finance approval creates a non-taxable reimbursement `PayItem` with `source: { kind: 'ExpenseClaim', id }` in a month that passes `payrollRunService.assertMonthOpen`, then recalculates that draft run. `lockRun` calls `markPaidForMonth`. Receipt and age rules come from `getSettings().expenses`.
- **Reports and analytics (3.9):** `/api/analytics` (`services/analyticsService.ts` reads only; `reportExportService.ts` builds Excel/PDF; `reportScheduleService.ts` + `cronJobs/reportSchedules.ts` email them).
  - Month ends: use `addDays(new Date(end.getTime() + 1), -1)` from `parseMonthKey`, never `workDateOf(end)` (23:59 UTC is already the next day in Lagos).
  - Payroll figures only with `payroll:read`; scheduled reports include them only if every recipient has it. Recipients are re-checked at send time.
  - Client charts are in `features/analytics/charts.tsx`: single series in the brand token, a table view on every chart, separate charts instead of two axes.
- **Staff numbers, photos and ID cards:**
  - `Staff.staffNumber` (STO-0001…) is set by a pre-save hook from the atomic `Counter` (`lib/staffNumber.ts`), never reused; the system admin row has none. `scripts/number-staff.ts` numbers older rows and issues missing cards.
  - Photos: `Staff.photo` `{ publicId, version }`, via `services/photoService.ts` (upload re-encodes; `photoBytes` caches sizes s/m/l). Responses carry only `photoVersion` (Staff `toJSON` and `toPublicStaff`). Browsers load `/api/people/:id/photo?size&v` (sets `Cross-Origin-Resource-Policy: cross-origin`). `STORAGE_DRIVER=memory` is demo-only.
  - Cards: `IdCard` (one row per issue, random `token` for the QR). `recordHire` issues one in the hire transaction; exit revokes, rejoin reissues. `services/idCardService.ts` compares the issued `details` with current ones, so a changed name/title/department/photo means "reissue first" (the PDF refuses). PDFs are drawn on demand (`services/idCardPdf.ts`: card size, or A4 sheets with mirrored backs). Mark as printed creates an `id_card` asset. Public check: `/api/verify/:token` (rate limited, no details when invalid). Return address: `getSettings().idCard`.
- **Docs page (Phase 4):** `/docs` in the client, `GET /api/docs` on the server. The content is in `server/content/docs.ts`, and each section has an `audience` (everyone, employee, timesheet, teamLead, admin or a permission). `services/docsService.ts` filters the sections on the server; super admins and HR get all of them. **When you change a feature, update its section in the same commit.** Deployment variables are in `docs/DEPLOYMENT.md`.
- **Privacy (Phase 4, NDPA):** `/api/privacy` (`services/privacyService.ts`). `exportPersonData` must cover every new model that stores something about a person (add it there and to the export test). Retention comes from `getSettings().retention`; `cronJobs/retention.ts` anonymises old applicants daily; former employees are anonymised only by a super admin (`anonymiseFormerEmployee`), which keeps the Staff row and statutory records. Never log objects with identifiers; `LOG_REDACT` in `lib/logger.ts` is the safety net. See `docs/DATA-PROTECTION.md`.
- **Indexes:** a query on a collection that grows daily (attendance, leave, payroll, ledgers, tasks) needs an index; add the shape to `tests/indexes.test.ts`. `scripts/query-plans.ts` finds collection scans on the demo (`DEMO_PRINT_URI=1 npm run demo`).
- **Lists:** opt-in pagination via `lib/pagination.ts`. `?page&limit` adds `meta` next to the existing keys.
- **Client:**
  - React 19 + strict TypeScript + Tailwind v4 tokens + Radix + TanStack Query + React Hook Form/zod. The design rules are in `docs/DESIGN.md`.
  - People screens live in `features/people/` (person page, profile dialog, record-a-change, directory, my profile).
  - `src/lib/api.ts` is a fetch client with `credentials: 'include'` that throws on non-2xx responses. Use it through TanStack Query hooks in each `features/*/hooks.ts`.
  - Shared primitives are in `src/components/ui` (`page.tsx` has PageHeader, DataTable, Tabs, FilterBar, MonthPicker). Routes in `app/router.tsx` load lazily through `page(() => import(...), 'Name')`, behind `RequireSession` and `Gate`.
  - Use the formatters in `lib/format.ts` (Lagos time, ₦). Write UI copy in sentence case.
  - Client tests mock the API at the fetch level (`src/test/utils.tsx`: `mockApi`, `renderAt`).

## Rules for working here
1. **Check `TASKS.md` before you start.** Work on the earliest unfinished phase unless the user says otherwise. Tick boxes and add a `## Log` line.
2. **Reference finding and decision IDs** in commit messages, for example `fix(attendance): … [BUG-01]`. Use Conventional Commits.
3. **Time zones.** Business time is `Africa/Lagos` (UTC+1, no DST). Never use `setHours`/`getDay`/`getDate` on the server.
4. **Money and HR records are sensitive.** Any change that writes to payroll, `SalaryHistory`, leave or attendance status needs a test, must be idempotent, and must be audited. Never run a migration or backfill against production without the user's explicit sign-off.
5. **Authorization.** Derive identity only from `req.staff`/`req.admin`. Every admin route uses `authorize('<permission>')`. Every write route gets a `validate(schema)`. No `$set: req.body`.
6. **Don't hard-delete employee data.** Deactivate instead.
7. **Keep the client and server contract in sync.** When you change an endpoint, update its caller in the same change.
8. **Branching.** Don't commit to `main`. The upgrade lives on `fix/phase-0-emergency`. **Don't push, open a PR or merge until every TASKS.md task is done** (owner's instruction).
9. **Fix what you touch** only within scope. Log anything else in `docs/AUDIT.md`.
10. **Destructive git operations** (history rewrite, force-push) need explicit approval every time.

## Gotchas
- `Attendance.status`: `present | late | absent | pending | weekend | leave`. `pending` is legacy.
- `Task.assignedBy` is the role string. The assigning team lead is `Task.assignedById`.
- `Staff.deductions` is **deprecated**: never read or write it.
- `Staff.status`: `active | terminated`. Legacy rows lack the field, so query `{ status: { $ne: 'terminated' } }`.
- The legacy `role: 'admin'` row (seeded super admin) is excluded from attendance jobs.
- In production, cookies use `sameSite: 'none'` and `secure: true`. Clear them with `getClearCookieOptions()`.
- Deploy the server and client together. The client relies on session-only auth and the newer endpoints (for example `/attendance/policy` with leave rules, `/manager/team-attendance`).
- `TaskStop` on a background `npm run demo` or `npx vite` can leave the child process listening. Before restarting, check the port and stop only processes whose command line is yours (`scripts/demo.ts`, `--port 5174`).
- If the owner's demo is already on 5001/5173, run your own on another port: `DEMO_PORT=5002 CORS_ORIGINS=http://localhost:5174` for the server, and `VITE_BACKEND_URL=http://localhost:5002/api` with `--port 5174` for the client. Never kill the owner's processes.

## Definition of done
Server tests pass (with a new test for the change), typecheck/lint/format are clean, the client builds, permissions are checked, HR/money/security writes are audited, `TASKS.md` is updated, and docs change if behavior changed.
