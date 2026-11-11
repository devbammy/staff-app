# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo.

## What this is
StarTech Staff is an internal staff management app for StarTech One (Nigeria, `Africa/Lagos`). It covers attendance with geofenced clock-in, tasks, leave, payroll, reviews, tickets, reports, departments, and announcements. **It is being upgraded into a full HRIS.**

- **Backlog and progress:** [`TASKS.md`](TASKS.md). Read it first in every session and update it as you go.
- **Known bugs:** [`docs/AUDIT.md`](docs/AUDIT.md). Finding IDs (SEC-xx, BUG-xx, UI-xx) are referenced in commits and tasks.
- **Target design:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). **Decisions:** [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Layout
```
client/   React 19 + Vite (rolldown-vite) + React Router 7 + SCSS modules + sonner. Deployed on Vercel.
server/   Express 5 + Mongoose 8 (MongoDB) + JWT cookies + node-cron + Cloudinary. ESM. Deployed on Render.
docs/     Audit, architecture, decisions.
```
These are two independent npm projects (there is no root workspace yet). Run commands inside `client/` or `server/`.

## Commands
```bash
# server (TypeScript, run with tsx: no build step)
cd server && npm install && npm run dev     # tsx watch server.ts, port 5000
cd server && npm run typecheck              # tsc for app code (strict) and tests
cd server && npm run smoke                  # boots server.ts against in-memory Mongo, checks /api/health
# client
cd client && npm install && npm run dev     # vite, http://localhost:5173
cd client && npm run lint && npm run build
cd server && npm test                       # vitest + supertest + in-memory MongoDB
```
Server tests live in `server/tests/*.test.js`. Each file gets its own in-memory mongod, and collections are wiped between tests. Use `tests/helpers.js` (`createStaff`, `staffCookie`, `adminCookie`). For time-dependent tests, use `vi.useFakeTimers({ toFake: ['Date'] })`: faking every timer hangs the Mongo driver. The first run downloads a mongod binary. There are no client tests yet.

> ⚠️ **`npm run dev`/`npm start` load `server/.env` and start the cron jobs.** If `MONGO_URI` there points at production, the absent job writes real absences and ₦ deductions. For local runs, point `MONGO_URI` at a local or test database. Automated checks use `npm test` or `npm run smoke`, which always use an in-memory DB.

The server is TypeScript (`strict`). `npm start` runs `tsx server.ts`. `server.js` is a small shim so hosts configured with `node server.js` keep working. Import paths keep the `.js` extension (NodeNext resolves them to `.ts`). Request typing lives in `types/express.d.ts` (`req.staff`, `req.admin`). Use `req.staff!` after `isStaff`. Throw `AppError` (`lib/errors.ts`) for client-safe errors, and use `respondWithError` in controller catch blocks. Tests use a looser `tests/tsconfig.json` (no null or implicit-any checks).

Env templates: `server/.env.example`, `client/.env.example`. **Never commit a real `.env`.** Never read, print, or copy secret files into chat or logs.

## How the code is wired (current state)
- **Auth.** There are two separate principals.
  - **Admin:** one account set by `ADMIN_EMAIL`/`ADMIN_PASSWORD` in env. Uses the `adminToken` cookie and the `isAdmin` middleware, which sets `req.admin = { role, email }` with **no id**.
  - **Staff:** stored in the `Staff` collection. Uses the `staffToken` cookie and the `isStaff` middleware, which loads the staff document and sets `req.staff = { id, role, name, department }` from the **current DB row**. Terminated staff are rejected.
  - **Managers** are Staff with `role: 'manager'`, checked by `isTeamLead`. A team lead's department is found with `Department.findOne({ teamLead })`. A manager leads at most one department.
- **App vs server:** `server/app.js` builds the Express app (middleware, routes, error handler) with no side effects, and tests import it. `server/server.js` connects the DB, starts the cron jobs and listens.
- **Layers:** `routes → validate(zodSchema) → controller → services/*`. Schemas live in `server/validation/*`. `validate()` **replaces `req.body` with the parsed data and strips unknown keys**, so controllers only see whitelisted fields. Business rules belong in `server/services/` (payroll, department, leave).
- **Time:** use `server/lib/time.js` for all business dates. A work date is stored as **UTC midnight of the Lagos calendar day** (`workDateOf`, `lagosTimeOn`, `parseWorkDate`, `parseMonthKey`). Attendance windows and penalties are in `server/config/attendancePolicy.js`, leave rules in `server/config/leavePolicy.js`.
- **Departments:** `Staff.department` is the source of truth and `Department.members` mirrors it. Change membership **only** through `services/departmentService.js` (`setStaffDepartment`, `createDepartment`, `changeTeamLead`, `replaceMembers`).
- **Client API:** `client/src/api/{admin,staff,manager}.js` wrap axios in `handleResponse`, which **never throws** and returns `{ success, data, message }`. Always branch on `success` and show `message` on failure. An axios interceptor (`api/axios.js`) redirects to login on a 401.
- **Client providers:** only the auth providers are global (`main.jsx`). The department and staff-list providers mount inside the admin route, and the team-lead provider inside the manager routes (`routes/AppRoute.jsx`). `ProtectedRoute` takes `role` and an optional `staffRole`.
- **Cron jobs** run in the web process on `Africa/Lagos` time: auto-absent (`utils/autoAbsentJob.js`, `runAutoAbsent()`, 10:00 on weekdays) and weekend marking (`cronJobs/autoWeekendMark.js`, `runWeekendMark()`). Both are idempotent.
- **Money:** penalties are written to `SalaryHistory` by `utils/salaryDeduction.js` (idempotent per staff, day and reason). Payroll sums the month's `SalaryHistory` through `services/payrollService.js` and stores a `deductionBreakdown` snapshot. Approving a leave reverses absence penalties unless that month's payroll already exists (`services/leaveService.js`).
- **Errors:** unknown `/api` routes return a JSON 404. `middleware/errorHandler.js` turns everything else into JSON and never leaks internals.

## Rules for working here
1. **Check `TASKS.md` before you start.** Work on the earliest unfinished phase unless the user says otherwise. Tick boxes and add a `## Log` line in the same commit.
2. **Reference finding IDs** in commit messages, for example `fix(attendance): send geolocation on clock-in [BUG-01]`. Use Conventional Commits.
3. **Time zones.** Business time is `Africa/Lagos` (UTC+1, no DST). Never use `setHours`/`getDay`/`getDate` on the server: use `server/lib/time.js`. Policy times go in `config/attendancePolicy.js`, not inline.
4. **Money and HR records are sensitive.** Any change that writes to payroll, `SalaryHistory`, leave balances, or attendance status needs a test, and must be idempotent and safe to re-run. Never write a migration or backfill that touches production money data without the user's explicit sign-off.
5. **Authorization.** Derive identity only from `req.staff` or `req.admin`. Never take it from the body or URL params. Every write route gets a `validate(schema)`. No `$set: req.body`.
6. **Don't hard-delete employee data.** Soft-delete or terminate instead.
7. **Keep the client and server contract in sync.** When you change an endpoint, update its caller in `client/src/api/*` in the same change.
8. **Branching.** Don't commit directly to `main`. The upgrade currently lives on `fix/phase-0-emergency`. **Don't push or merge until every TASKS.md task is done** (owner's instruction). Keep commits small: one finding or sub-feature each.
9. **Fix what you touch** only within scope. Log anything else you notice in `docs/AUDIT.md` instead of silently fixing it.
10. **Destructive git operations** (history rewrite, force-push) need explicit approval from the user every time.

## Gotchas
- `Attendance.status`: `present | late | absent | pending | weekend | leave`. `pending` is legacy; new clock-ins are `present` or `late`.
- `Task.assignedBy` is the **role string** (`'Admin'` | `'Manager'`). The team lead who assigned a task is `Task.assignedById` (null for admin-assigned and legacy rows).
- `Staff.deductions` is **deprecated**: never read or write it. Deductions live in `SalaryHistory`.
- `Staff.status`: `active | terminated`. Legacy rows have no field, so query with `{ status: { $ne: 'terminated' } }`, not `{ status: 'active' }`.
- `Staff.role` still allows `'admin'` in the model for legacy rows, but the API can't create one, and admin-panel access doesn't use it.
- In production, cookies use `sameSite: 'none'` and `secure: true`. Clear them with `getClearCookieOptions()`.
- Several deprecated route aliases are kept for rollout safety: `POST /leave/:id/apply`, `GET /payroll/:staffId` (own ID only) and `POST /attendance/today`. Remove them once the new client is deployed everywhere.
- The client folders `managaStaff/` and `CreateSfaff.jsx` contain typos. Rename them in a dedicated commit, not mixed with logic changes.
- The office geofence is in `server/config/location.js` (one site, 1 km radius).

## Definition of done
Server tests pass (`npm test`, including a new test for the change), client lint has 0 errors, the client builds, permissions are checked, `TASKS.md` is updated, and a doc note is added if behavior changed. From Phase 2 onward, the change is also audit-logged if it touches HR or money data.
