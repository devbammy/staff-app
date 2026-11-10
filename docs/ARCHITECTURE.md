# Architecture

## Current state (as of `b0fe4e1`)

```
Browser (React SPA on Vercel)
  │  axios, withCredentials (httpOnly cookies) + tokens also kept in localStorage
  ▼
Express 5 API on Render  ── node-cron jobs (same process)
  │  routes → controllers (all logic) → Mongoose models
  ▼
MongoDB            Cloudinary (report uploads)
```

**Collections:** `Staff`, `Department`, `Attendance`, `Leave`, `Payroll`, `SalaryHistory`, `Task`, `PerformanceReview`, `Notification`, `Ticket`, `Report`.

**Main weaknesses:**
- No service layer, validation, tests, or pagination.
- Two parallel auth systems.
- Business rules are hard-coded.
- Cron jobs are coupled to the web process.
- Department membership is stored on both `Staff` and `Department`.

Details are in `AUDIT.md`.

## Target state

```
client/ (React + TS, TanStack Query, design system, route-level RBAC)
server/
  src/
    config/          env parsing (zod), db, logger
    modules/
      auth/          routes.ts, controller.ts, service.ts, schema.ts (zod), *.test.ts
      employees/
      attendance/
      leave/
      payroll/
      performance/
      recruitment/
      ...
    shared/
      middleware/    authenticate, authorize(permission), validate(schema), errorHandler, rateLimit
      lib/           time (Africa/Lagos), money (integer kobo), pagination, AppError
      audit/         auditLog service (append-only)
    jobs/            scheduled jobs; run by a separate worker entrypoint
    app.ts           express app (no listen), imported by tests
    server.ts        listen
    worker.ts        job runner
```

### Principles
1. **Organize by feature (module), not by layer.** Each module owns its routes, controller, service, schema, and tests.
2. **Controllers are thin.** They parse the request, call a service, and shape the response. **Services** hold business rules and transactions.
3. **Validate at the edge.** Each route declares a zod schema. Unknown fields are stripped.
4. **One identity model.** A `User` has a `role` and permissions; an `Employee` holds the HR profile and links to a `User`. Authorization uses permission checks (`authorize('payroll:approve')`), not ad-hoc role strings.
5. **Money:** store integer **kobo**, never floats. Payroll runs are immutable once approved. Corrections are adjustment entries.
6. **Ledgers over counters.** Leave balances and deductions are append-only ledgers that are summed when read (or cached as projections), never mutable counters.
7. **Time:** store UTC and compute business dates in `Africa/Lagos` through one helper. A "work date" is a `YYYY-MM-DD` string, so there's no timezone ambiguity.
8. **Audit everything sensitive.** Record actor, action, entity, before and after values, IP, and timestamp.
9. **Make jobs idempotent and lock them** so a re-run or a second instance can't double-deduct.
10. **Use a standard API envelope.** Success responses are `{ data, meta? }`. Errors are `{ error: { code, message, details? } }`. Lists take `?page&limit&sort&filter`.

### Data model sketch (Phase 3)
- `User` (auth) 1:1 `Employee` (HR profile). `Employee.managerId` points to another `Employee`, which gives the org chart.
- `Department`, `JobTitle`, `Grade`, `Location`, `Shift`, `Holiday`.
- `AttendanceRecord` (employee, workDate, status, clockIn/out, source, geo) and `AttendanceCorrection`.
- `LeaveType`, `LeavePolicy`, `LeaveRequest`, `LeaveLedgerEntry`.
- `SalaryStructure`, `PayrollRun`, `Payslip`, `PayslipLine`, `Adjustment`, `StatutoryConfig` (versioned).
- `ReviewCycle`, `Goal`, `Review`, `Feedback`.
- `Requisition`, `Candidate`, `Application`, `Interview`, `Offer`, `OnboardingChecklist`.
- `Announcement`, `NotificationPref`, `Ticket`, `Document`, `Asset`, `ExpenseClaim`, `AuditLog`, `Setting`.

The database choice (Mongo versus Postgres) is decision D2 in `DECISIONS.md`. The module structure above works with either.
