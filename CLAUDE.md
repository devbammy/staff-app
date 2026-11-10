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
# server
cd server && npm install && npm run dev     # nodemon server.js, port 5000
# client
cd client && npm install && npm run dev     # vite, http://localhost:5173
cd client && npm run lint && npm run build
```
There are **no tests yet** (Phase 2 adds Vitest). Until then, verify by running the app.

Env templates: `server/.env.example`, `client/.env.example`. **Never commit a real `.env`.** Never read, print, or copy secret files into chat or logs.

## How the code is wired (current state)
- **Auth.** There are two separate principals.
  - **Admin:** one account set by `ADMIN_EMAIL`/`ADMIN_PASSWORD` in env. Uses the `adminToken` cookie and the `isAdmin` middleware, which sets `req.admin = { role, email }` with **no id**.
  - **Staff:** stored in the `Staff` collection. Uses the `staffToken` cookie and the `isStaff` middleware, which sets `req.staff` to the decoded JWT `{ id, role }`.
  - **Managers** are Staff with `role: 'manager'`, checked by `isTeamLead`. A team lead's department is found with `Department.findOne({ teamLead })`.
- **Routes** are mounted in `server/server.js` under `/api/*`. Controllers hold all the logic. There is no service layer yet.
- **Client API:** `client/src/api/{admin,staff,manager}.js` wrap axios in `handleResponse`, which **never throws** and returns `{ success, data, message }`. Branch on `success`; don't rely on `try/catch` (see UI-01).
- **Cron jobs** run in the web process: auto-absent (`utils/autoAbsentJob.js`, 09:00 UTC on weekdays) and weekend marking (`cronJobs/autoWeekendMark.js`).
- **Money:** penalties are written to `SalaryHistory` by `utils/salaryDeduction.js`. Payroll is generated per staff member per month in `payrollController`.

## Rules for working here
1. **Check `TASKS.md` before you start.** Work on the earliest unfinished phase unless the user says otherwise. Tick boxes and add a `## Log` line in the same commit.
2. **Reference finding IDs** in commit messages, for example `fix(attendance): send geolocation on clock-in [BUG-01]`. Use Conventional Commits.
3. **Time zones.** Business time is `Africa/Lagos` (UTC+1, no DST). Don't add new `setHours` or `getDay` calls. Use the shared time helper once it exists (BUG-10). Until then, be explicit about UTC versus Lagos in comments.
4. **Money and HR records are sensitive.** Any change that writes to payroll, `SalaryHistory`, leave balances, or attendance status needs a test, and must be idempotent and safe to re-run. Never write a migration or backfill that touches production money data without the user's explicit sign-off.
5. **Authorization.** Derive identity only from `req.staff` or `req.admin`. Never take it from the body or URL params. Whitelist and validate every input field. No `$set: req.body`.
6. **Don't hard-delete employee data.** Soft-delete or terminate instead.
7. **Keep the client and server contract in sync.** When you change an endpoint, update its caller in `client/src/api/*` in the same change.
8. **Small PRs.** One finding or one sub-feature per branch. Branch from `main`, and don't commit directly to `main`.
9. **Fix what you touch** only within scope. Log anything else you notice in `docs/AUDIT.md` instead of silently fixing it.
10. **Destructive git operations** (history rewrite, force-push) need explicit approval from the user every time.

## Gotchas
- `Attendance.status` enum: `present | late | absent | pending | weekend`. The code writes `leave`, which isn't in the enum (BUG-03).
- `Task.assignedBy` is the **string** `'Admin'` or `'Manager'`, not a ref (BUG-07).
- `Staff.deductions` is a running counter that payroll resets. Don't build on it (BUG-05).
- `Staff.role` includes `'admin'`, but admin-panel access doesn't use it.
- In production, cookies use `sameSite: 'none'` and `secure: true`. Calls to clear them must pass matching options.
- The client folders `managaStaff/` and `CreateSfaff.jsx` contain typos. Rename them in a dedicated commit, not mixed with logic changes.
- The office geofence is in `server/config/location.js` (one site, 1 km radius).

## Definition of done (from Phase 2 onward)
Lint passes, tests pass (including a new test for the change), the client builds, permissions are checked, the change is audit-logged if it touches HR or money data, `TASKS.md` is updated, and a doc note is added if behavior changed.
