# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo.

## What this is
StarTech Staff is an internal staff management app for StarTech One (Nigeria, `Africa/Lagos`). It covers attendance with geofenced clock-in, tasks, leave, payroll, reviews, tickets, reports, departments, and announcements. **It is being upgraded into a full HRIS.**

- **Backlog and progress:** [`TASKS.md`](TASKS.md). Read it first in every session and update it as you go.
- **Known bugs:** [`docs/AUDIT.md`](docs/AUDIT.md). Finding IDs (SEC-xx, BUG-xx, UI-xx) are referenced in commits and tasks.
- **Target design:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). **Decisions:** [`docs/DECISIONS.md`](docs/DECISIONS.md) (D1 TypeScript, D2 MongoDB, D3 Render free tier, D4 Resend later, D5 tenant-ready single company, D6 UI overhaul).

## Layout
```
client/   React 19 + Vite (rolldown-vite) + React Router 7. Deployed on Vercel. Being rebuilt (Phase 2B).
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
- **Sessions.** The new API is `/api/auth/*` (login, me, logout, change-password, forgot-password, reset-password) with one httpOnly `session` cookie and no tokens in bodies.
  - **Legacy** `/staff/login` and `/admin/login` (current UI) still set `staffToken`/`adminToken` and return tokens. Remove them when the new UI ships (SEC-07).
  - Middleware accepts both. Legacy admin tokens without `adminRole` count as `super_admin` until they expire.
  - Lockout: 5 failures → 15 minutes.
  - A password change revokes older sessions (`passwordChangedAt` vs JWT `iat`).
  - `mustChangePassword` blocks new-UI sessions with `403 PASSWORD_CHANGE_REQUIRED` until changed.
- **Time:** use `lib/time.ts` for every business date. A work date is stored as **UTC midnight of the Lagos calendar day** (`workDateOf`, `lagosTimeOn`, `parseWorkDate`, `parseMonthKey`).
- **Settings:** attendance windows (HH:MM Lagos), penalties, office geofences (several allowed) and leave rules come from `services/settingsService.ts` (`getSettings()`, 30s cache, `DEFAULT_SETTINGS`). They are editable at `GET/PUT /api/admin/settings`. Don't hard-code policy values.
- **Departments:** `Staff.department` is the source of truth and `Department.members` mirrors it. Change membership only through `services/departmentService.ts`.
- **Money:**
  - Penalties go to `SalaryHistory` via `utils/salaryDeduction.ts`, idempotent per staff, day and reason.
  - Payroll is generated by `services/payrollService.generatePayrollForMonth`, in a transaction, summing that month's `SalaryHistory`.
  - Leave approval (`services/leaveService.ts`, in a transaction) reverses absence penalties unless that month's payroll already exists.
  - `lib/transactions.ts` `withTransaction()` falls back to plain writes on standalone Mongo.
- **Audit:** `services/auditService.ts` `recordAudit(req, { action, entity, before, after })` stores changed fields only, with secrets redacted. **Every HR, money or security write must be audited**, inside the same transaction when there is one. The log is append-only, and `GET /api/admin/audit-logs` reads it.
- **Jobs (free tier):** `utils/autoAbsentJob.ts` ticks every 10 minutes on weekdays and on boot. `cronJobs/autoWeekendMark.ts` runs hourly on weekends and on boot. `lib/jobs.ts` `runOnce(job, day)` makes each day run once, so missed runs are caught up when the instance wakes.
- **Tenancy (D5):** every top-level model has `organization` (via `models/plugins/tenant.ts`, defaulting to `DEFAULT_ORGANIZATION_ID`). Queries aren't scoped yet. Apply `tenantPlugin` to every new top-level model.
- **Lists:** opt-in pagination via `lib/pagination.ts`. `?page&limit` adds `meta` next to the existing keys.
- **Client (current, pre-2B):** `client/src/api/*` wrap axios in `handleResponse`, which never throws, so branch on `success`. The 401 interceptor is in `api/axios.js`.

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
- Deprecated route aliases kept for rollout: `POST /leave/:id/apply`, `GET /payroll/:staffId` (own ID only), `POST /attendance/today`, and the legacy logins. Remove them with the old UI.
- In production, cookies use `sameSite: 'none'` and `secure: true`. Clear them with `getClearCookieOptions()`.
- Typos in the old client folders (`managaStaff/`, `CreateSfaff.jsx`) disappear with the 2B rebuild.

## Definition of done
Server tests pass (with a new test for the change), typecheck/lint/format are clean, the client builds, permissions are checked, HR/money/security writes are audited, `TASKS.md` is updated, and docs change if behavior changed.
