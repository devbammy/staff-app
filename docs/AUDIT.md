# Codebase Audit — StarTech Staff

**Audit date:** 2026-11-10 · **Commit audited:** `b0fe4e1` · **Scope:** all of `server/` and `client/src/`

No code was changed during this audit. Each finding has an ID that `TASKS.md` refers to.

> **Status (2026-11-12):** all §1–4 findings are fixed on branch `fix/phase-0-emergency`, including SEC-06 (real admin accounts), SEC-07 (session cookie only), UI-11 (landing page removed) and UI-12 (accessible primitives; full audit in Phase 4). SEC-12 (office network and reception kiosk check-in) and the holiday part of BUG-20 were closed in Phase 3.2. SEC-01 is closed: the owner confirmed Twilio was never used, so no regeneration or history purge is needed. The production data check (§ below) doesn't apply, because the current database is development only and production will start on a new one. This document is the original snapshot; `TASKS.md` tracks resolution.

**Severity**
- **P0 (critical):** a security hole or a core feature that doesn't work in production. Fix it now.
- **P1 (high):** wrong data, money errors, or an authorization gap.
- **P2 (medium):** broken edge cases, bad UX, or inconsistent behavior.
- **P3 (low):** cleanup and hygiene.

---

## 1. Security

| ID | Sev | Where | Problem | Recommended fix |
|---|---|---|---|---|
| SEC-01 | **P0** | `client/src/assets/twilio_2FA_recovery_code.txt` | A Twilio 2FA recovery code is committed to git. It also lives in `src/assets`, so any import could ship it in the client bundle. | Treat the code as burned: regenerate the Twilio recovery codes now. Delete the file, then purge it from history (`git filter-repo --path ... --invert-paths`) and force-push. Every clone and fork has to re-clone. |
| SEC-02 | **P0** | `client/.env` | The `.env` file is tracked in git, and `client/.gitignore` doesn't exclude it. Today it probably holds only `VITE_BACKEND_URL`, but the next secret added to it would leak. | `git rm --cached client/.env`, add `.env*` (with an exception for `!.env.example`) to both `.gitignore` files, and commit `.env.example` files. |
| SEC-03 | **P0** | `routes/leaveRoutes.js`, `leaveController.applyLeave` | **IDOR.** The staff ID comes from the URL (`/leave/:id/apply`), not from the token, so any logged-in staff member can file leave for anyone else. | Use `req.staff.id`, and change the route to `POST /leave/apply`. |
| SEC-04 | **P0** | `routes/payrollRoutes.js`, `payrollController.getStaffPayroll` | **IDOR.** `GET /payroll/:staffId` is guarded only by `isStaff`, so any staff member can read any colleague's salary history. | Add `GET /payroll/me`, which uses `req.staff.id`. Let admins read by ID only on an admin-guarded route. |
| SEC-05 | **P0** | `ticketController.replyTicket` / `resolveTicket` / `closeTicket` | Any staff member can reply to, resolve, or close **any** ticket, because there is no ownership check. `senderRole` comes from the request body, so staff can post messages that show as **"Admin Support"**. | Check `ticket.createdBy === req.staff.id`. Derive `senderRole` from the authenticated principal and never from the body. |
| SEC-06 | P1 | `adminController.adminLogin` | There is one shared admin account, set by `ADMIN_EMAIL`/`ADMIN_PASSWORD` in env. The password is compared in plain text, nothing is rate-limited, and nothing records which admin did what. The admin JWT has no `id`. | Move admins into the user collection with hashed passwords and roles (`super_admin`, `hr`, `finance`, and so on). Add rate limiting and an audit log. |
| SEC-07 | P1 | `AdminAuthContext`, `StaffAuthContext` | JWTs are returned in the response body **and** stored in `localStorage`, which defeats the httpOnly cookie because any XSS can steal the token. The client also decides it is logged in just because a `localStorage` key exists, without validating it. | Stop returning the token in the body. Keep the httpOnly cookie only. Bootstrap the session with a `GET /auth/me` call. |
| SEC-08 | P1 | none (missing) | There is no admin logout endpoint. Logging out on the client only clears `localStorage`, so the `adminToken` cookie stays valid for 24 hours. | Add `POST /admin/logout` that clears the cookie. |
| SEC-09 | P1 | `staffController.staffLogout` | `res.clearCookie('staffToken')` is called without the `secure`/`sameSite` options the cookie was set with. In production (`sameSite: 'none'`, `secure: true`) browsers may not clear the cookie. | Pass the same options from `getCookieOptions()` (without `maxAge`). |
| SEC-10 | P1 | `adminController.registerStaff` / `updateStaff`, `taskController.updateTask`, `managerController.updateTaskByTeamLead` | **Mass assignment.** `req.body` is passed straight into `$set` or `Object.assign`. An admin request, or a team-lead request if that route worked, can overwrite any field: `deductions`, `role`, `assignedTo`, `department`, and so on. | Validate and whitelist every input with a schema library (zod or joi). |
| SEC-11 | P1 | `staffController.updateStaffProfile` | Staff can change their **own department** from the API, which breaks `Department.members`. A password change doesn't ask for the current password, and there is no password policy. | Remove `department` from the self-service fields. Require `currentPassword`. Enforce a minimum strength. |
| SEC-12 | P1 | `attendanceController.clockIn` | The geofence trusts `lat`/`lng` sent by the client, which anyone can spoof from devtools. | Accept it as a soft control. Add IP allow-listing for the office network or QR/NFC check-in at the office, and log `accuracy` for flagging. |
| SEC-13 | P2 | `server.js` | There is no `helmet`, no rate limiter, no request body size limit, and no central error handler. Some handlers leak `err.message` to clients (tickets, reports, salary history). Multer errors fall through to Express's default HTML error page. | Add `helmet`, `express-rate-limit` (strict on `/login`), `express.json({ limit })`, and one JSON error middleware. |
| SEC-14 | P2 | `isStaff.js`, `isTeamLead.js` | `req.staff` is the decoded JWT, so a role change takes up to 24 hours to apply (a demoted manager keeps access). The middleware already loads the staff document and then throws it away. | Attach the DB document (`req.staff = staff`) and authorize against its current role. |
| SEC-15 | P2 | `notificationController.markAsRead` | Any staff member can add themselves to `readBy` on any notification, even ones not sent to them. This inflates read rates above 100%. | Filter `{ _id: id, recipients: staffId }`. |
| SEC-16 | P3 | `server.js` | CORS origins and the Render ping URL are hard-coded. | Move them to env (`CORS_ORIGINS`, `PING_URL`). |

## 2. Critical functional bugs (P0)

| ID | Where | Problem | Recommended fix |
|---|---|---|---|
| BUG-01 | `client/src/components/StaffHeader.jsx` → `api/staff.js clockIn()` | **Clock-in is broken.** The client sends `POST /attendance/clock-in` with **no body**. Since commit `1b52829` the server requires `lat`/`lng` and returns `400 "Location required to clock in"`. Nobody can clock in from the UI, so the 10:00 cron job marks everyone absent and deducts ₦500 each day. | Call `navigator.geolocation.getCurrentPosition` in the header and send `{ lat, lng, accuracy }`. Handle permission denial with a clear message. |
| BUG-02 | `attendanceController.clockIn` (line ~54) | `lateStart.setUTCHours(20, 15)` is 21:15 Lagos time, not 09:15 as the comment says. **Nobody is ever marked late**, and nothing is ever set to `present`: on-time staff stay `pending` forever. | Use `setUTCHours(8, 15)`. Set the on-time status to `'present'`. |
| BUG-03 | `utils/autoAbsentJob.js` + `models/Attendance.js` | The job creates `status: 'leave'`, but the enum is `['present','late','absent','pending','weekend']`. The first staff member on approved leave throws a validation error. The `try` wraps the **whole loop**, so everyone after that person is never marked absent. | Add `'leave'` (and later `'holiday'`) to the enum. Put a try/catch around each staff member. |
| BUG-04 | `payrollController.generatePayroll` | It writes `deductions: totalDeductions`, but the schema field is `totalDeductions`, so every stored payroll shows **₦0 deductions** even though `netSalary` subtracted them. | Use the right field name. Better: compute deductions from `SalaryHistory` for that month (see BUG-05). |
| BUG-05 | `payrollController.generatePayroll` + `Staff.deductions` | Payroll uses a running `Staff.deductions` counter and resets it to 0 whenever payroll is generated, for **whatever month was requested**. Generate March after April's deductions have started and March absorbs them. There are two sources of truth (`Staff.deductions` and `SalaryHistory`) and no transaction. | Remove `Staff.deductions`. Get the deductions from `SalaryHistory` filtered by `month`, inside a transaction. Make payroll runs immutable once approved. |
| BUG-06 | `routes/ticketRoutes.js` | `PUT /reply/:ticketId` is registered twice and the `isStaff` version comes first, so **admins can't reply to tickets**. The request has an `adminToken` cookie and no `staffToken`, so it gets a 401. | Split the routes: `/tickets/:id/messages` (staff) and `/admin/tickets/:id/messages` (admin). |
| BUG-07 | `managerController.updateTaskByTeamLead` | It compares `task.assignedBy` (the string `'Manager'`) with the team lead's ObjectId, so the check **always fails and returns 403**. Team leads can never edit tasks. | Store `assignedBy` as an ObjectId ref plus an `assignedByRole` field, and compare against that. |
| BUG-08 | `routes/taskRoutes.js` `/teamlead/assign` | This route calls `assignTask`, which requires `req.admin`, so it always returns 403. It's dead code, and `/manager/assign-task` does the same job. | Delete it. |

## 3. Data-integrity and logic bugs (P1)

| ID | Where | Problem | Recommended fix |
|---|---|---|---|
| BUG-09 | `attendanceController.getTodayAttendance` vs `clockIn` vs cron | Three different time windows. The UI enables clock-in from 08:30 to 09:30. The server accepts any time after 08:30. Late is meant to start at 09:15. Auto-absent runs at 10:00. | Put one `ATTENDANCE_POLICY` config in one module (open, late, close, and absent cutoff) and use it everywhere. Later, make it configurable per shift. |
| BUG-10 | `attendanceController` (all) | Timezone handling is mixed. `clockIn` uses `getDay()` (server local time), `clockOut` uses `setHours` (local), and everything else uses UTC. "Lagos midnight" is actually UTC midnight, which is 01:00 in Lagos. | Use one helper based on `Africa/Lagos` (`moment-timezone` is already installed, or `date-fns-tz`). Pass `{ timezone: 'Africa/Lagos' }` to `node-cron`. |
| BUG-11 | `attendanceController.clockIn` | `location` and `isLocationValid` are written, but they aren't in the schema, so Mongoose silently drops them. `salaryDeducted` (used by the cron job) isn't in the schema either, so the job's guard never holds. | Add `location`, `isLocationValid`, and `salaryDeducted` to `Attendance`. |
| BUG-12 | `leaveController.updateLeaveStatus` | `reviewedBy = req.admin?.id`, but the admin JWT has no `id`, so it is always `null`. When a leave is approved after the fact, the absences and ₦500 deductions already recorded for those days aren't reversed. | Record the reviewer properly once real admin accounts exist (SEC-06). On approval, reconcile the affected attendance rows and reverse the `SalaryHistory` entries. |
| BUG-13 | `leaveController.applyLeave` | Dates aren't validated (`new Date(undefined)` is an Invalid Date that gets past the `start > end` check). Leave can be backdated. There are no leave balances or entitlements, and weekends and holidays count toward duration. | Validate the input, block past dates (configurable), and add a leave-balance ledger (Phase 3). |
| BUG-14 | `departmentController.updateDepartmentMembers` | Removed members keep `staff.department` pointing at the department. One person can end up in several departments' `members`. | Use a single source of truth: `Staff.department`. Build the members list with a query, or update both sides in a transaction. |
| BUG-15 | `departmentController.updateTeamLead` / `createDepartment` | The old team lead isn't unset. The team lead isn't added to `members`. One manager can lead several departments, but `findOne({ teamLead })` only ever returns the first. | Enforce one lead per department, or support several on purpose. Keep `members` in sync. |
| BUG-16 | `adminController.deleteStaff` | It hard-deletes. Department `members`/`teamLead`, tasks, attendance, payroll, and leave are left pointing at a staff member who no longer exists, and populate calls return `null`. That loses HR records you may be required to keep. | Soft-delete or terminate: set `status: 'terminated'` with `exitDate`. Never hard-delete an employee record. |
| BUG-17 | `adminController.updateStaff` | Changing `department` or `role` doesn't update `Department.members` or `teamLead`. | Run it through a service function that keeps both sides consistent. |
| BUG-18 | `taskController.assignTask` | `targetStaff.department._id` throws if the staff member has no department, which returns a 500. | Return a 400 that explains the problem, or make `department` optional on Task. |
| BUG-19 | `taskController.viewMyTasks` | It populates `assignedBy`, which is a string enum and not a ref, so every task shows "System Admin". | Fixed by BUG-07's schema change. |
| BUG-20 | `utils/autoAbsentJob.js` | It runs for **every** Staff document, including `role: 'admin'` rows, people hired today, and anyone exempt, and it ignores public holidays. It also makes one `Leave.findOne` query per staff member. | Filter to active employees who need to clock in. Load leaves in one query. Add a holiday calendar. |
| BUG-21 | `attendanceController.getMyAttendance` | It returns **404** when there are no records. The client treats that as an error. | Return `200` with an empty array. |
| BUG-22 | `client/src/api/admin.js getAttendanceForWeek` | It sends `dateFrom`/`dateTo`, which the server ignores, so the admin dashboard downloads **every attendance record ever made**. | Support `from`/`to` on the server and paginate. |
| BUG-23 | `client/src/api/admin.js exportAttendance` | It calls `/attendance/export/:staffId`, which doesn't exist. | Remove it, or use `/attendance/export?staffId=`. |

## 4. Client bugs (P1–P2)

| ID | Sev | Where | Problem | Recommended fix |
|---|---|---|---|---|
| UI-01 | P1 | `api/handleResponse.js` + most pages | `handleResponse` **never throws**, so every `try/catch` around it is dead code. `Leave.jsx` shows "Leave request submitted successfully" and navigates away **even when the request fails**. `Payroll.jsx` fails silently. | Pick one convention: either always branch on `res.success`, or let it throw. Then fix every call site. |
| UI-02 | P1 | `main.jsx` + `DepartmentContext`, `StaffContext`, `ManagerContext` | Admin-only and manager-only data loads **on every page load for every visitor**, including the landing page and regular staff. Most of those calls fail with 401/403. The data is fetched before login, so the lists stay empty until a hard refresh. | Mount these providers inside the protected layouts. Better: switch to TanStack Query, which handles caching and refetching. |
| UI-03 | P1 | `AdminAuthContext.login` catch block | It calls `setStaff`, which doesn't exist here, so it throws a `ReferenceError`. | Remove the call. |
| UI-04 | P1 | `StaffLayout.jsx` | `staff.role` crashes if `staff` is null, for example when the `staff` key is missing from `localStorage`. | Use `staff?.role` and show a loading state. |
| UI-05 | P2 | `ProtectedRoute.jsx` + routes | Manager pages (`/staff/manager-dashboard` and so on) don't check the role, so regular staff see broken pages. There is no 401 interceptor, so an expired session leaves users on pages that fail silently. | Add a `requireRole` prop. Add an axios response interceptor that redirects to login on 401. |
| UI-06 | P2 | `StaffDashboard.jsx` | It filters on `'in progress'`, but the status value is `'in-progress'`, so the active-task count is wrong. `slice(-4).reverse()` on a list sorted newest-first shows the **oldest** tasks as "recent". | Use `'in-progress'` and `slice(0, 4)`. |
| UI-07 | P2 | `MyProfile.jsx` | Users can edit email and phone, but the server ignores both, so the change looks saved and isn't. The documents list is hard-coded fake data. `refreshStaffData` doesn't exist. | Match the form to what the API actually supports. Remove the fake documents. |
| UI-08 | P2 | `CreateSfaff.jsx` | The "System Admin" role option creates a Staff row with `role: 'admin'`. That row can't reach the admin panel and is hidden from every staff list. | Remove the option until real admin accounts exist (SEC-06). |
| UI-09 | P2 | `StaffDashboard.jsx` | "Net Take-home" is `salary - deductions`, which isn't a payslip value. It ignores tax and pension. | Show the latest payslip's net pay. |
| UI-10 | P3 | `api/staff.js getTodayAttendance` | It uses POST for a read. | Change it to GET. |
| UI-11 | P3 | `App.jsx` (landing) | It shows invented marketing claims ("500+ regional managers", "Automated Payroll v2.0") and a YouTube demo. | Replace with an honest internal-portal login page. |
| UI-12 | P3 | general | There are about 10 stray `console.log` calls, no accessibility on clickable `div`s (no buttons, roles, or keyboard support), and `window.confirm` for destructive actions. The client uses two toast libraries (`sonner` and `react-hot-toast`). `@reduxjs/toolkit` and `react-redux` are installed but unused. | Clean up during the UI rebuild. |

## 5. Tech debt and structure (P3, but it blocks the upgrade)

- **No tests at all** on either side. There is also no CI, no lint config on the server, and no Prettier config.
- **No input validation layer.** Each controller checks inputs by hand, or doesn't.
- **No service layer.** Business rules (deductions, department sync) are spread across controllers and cron jobs.
- **No pagination** on any list endpoint (staff, attendance, tasks, notifications, tickets, payroll).
- **N+1 queries** in `getAllNotificationsWithReaders`, `getDepartmentReadAnalytics`, `getDepartmentRecommendations`, and `autoAbsentJob`.
- **Hard-coded business rules:** the ₦500 penalties, the 08:30/09:15 windows, the office coordinates and the 1 km radius.
- **The cron jobs run in the web process.** If the service scales to 2 or more instances, the jobs run twice. On Render's free tier the keep-alive ping hides cold starts.
- There is a stray `https:` label in `server.js` (it's harmless, but it's leftover from a paste).
- Folder and file typos: `managaStaff/`, `CreateSfaff.jsx`, `getcurrentWeekDates.js`. `client/README.md` is still the Vite template.
- There is commented-out dead code (`autoAbsentJob.js` has a full old copy) and stray assets (`backup.txt`, `react.svg`).
- **Fake personal photos** sit in `src/assets`. Check that you have consent from the people shown before using real staff photos.
- `Report.department` is free text rather than a department ref.
- `PerformanceReview.reviewer` is a free-text string. Reviews are a single 1–5 number with no goals, competencies, or cycles.

## 5b. Found during the upgrade

| ID | Severity | Where | Problem | Fix |
|---|---|---|---|---|
| DEP-01 | P2 | `client/package.json` (dev and runtime dependencies) | `npm audit` reports 28 known vulnerabilities in existing dependencies (vitest/tinypool critical, react-router, zod, postcss, axios and others). None come from packages added during the upgrade. `axios` is still listed although the new client doesn't use it. | **Fixed in the Phase 4 security pass.** axios removed from both apps (the server keep-alive uses built-in `fetch`); `npm audit fix` plus vitest 5 cleared the rest except: **zod 3** (high, ReDoS-style advisory, fixed only in zod 4, a breaking change across every schema) and **exceljs → uuid** (moderate, no patched exceljs yet). Both are **accepted for now**: request bodies are capped at 100 KB and list fields have `.max()`, and exceljs only *writes* reports from our own data. CI runs `npm audit --omit=dev --audit-level=critical` for both apps so new criticals fail the build. Follow-up: migrate to zod 4 (`DEP-02`). Install scripts: `allowScripts` denies `esbuild` and `mongodb-memory-server` postinstall (neither is needed; tests, build and smoke pass without them). |
| SEC-17 | P1 | `lib/logger.ts` (pino-http) | Request logs included response headers, so the `Set-Cookie` header with the session JWT (and the 2FA challenge cookie) was written to the Render logs on every sign-in. Anyone with log access could have reused a live session. | **Fixed in Phase 4** (data protection pass): `res.headers["set-cookie"]`, the kiosk token and identifier fields are redacted; covered by a test. **Owner:** after deploying, rotate `JWT_SECRET` once to end any session that was logged, and clear old Render logs if possible. |
| DEP-02 | P3 | both apps | zod 3 has a high advisory fixed only in zod 4. | Migrate schemas to zod 4 (mostly `.errors` → `.issues`, `z.string().email()` → `z.email()`); run the full suite. |

## 6. Top 10 to fix first

1. SEC-01, SEC-02: rotate and purge the leaked secrets.
2. BUG-01: clock-in sends location (**this is costing staff ₦500 a day if production matches the repo**).
3. BUG-02, BUG-03: late threshold and the `leave` enum.
4. SEC-03, SEC-04, SEC-05: IDORs on leave, payroll, and tickets.
5. BUG-04, BUG-05: payroll deduction bookkeeping.
6. BUG-06, BUG-07: admin ticket replies and team-lead task edits.
7. UI-01: false "success" toasts.
8. SEC-07, SEC-08, SEC-09: session handling and logout.
9. BUG-10: one timezone helper.
10. UI-02: stop fetching admin data for every visitor.

> **Before fixing BUG-01–BUG-03, check production data.** If production really runs this code, a backfill is probably needed: void the wrongful `absent` records and the ₦500 `SalaryHistory` rows since the geofence commit went live. Talk to HR or Finance before you change any money records.
