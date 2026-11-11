# Decision log

Each entry records the date, the decision, its status (`proposed`, `accepted`, or `superseded`), the context, the options considered, the outcome, and the consequences. Add entries in order and never rewrite an old one; supersede it with a new entry instead.

---

## D1: Language: TypeScript or JavaScript
**Status:** accepted 2026-11-11 (outcome below) · **Recommendation:** adopt TypeScript gradually, server first. Payroll and leave logic benefit most from types.

## D2: Database: MongoDB or PostgreSQL
**Status:** accepted 2026-11-11: stay on MongoDB (outcome below) · **Recommendation was:** PostgreSQL + Prisma for the new modules (payroll, leave ledger, audit log). These need joins, constraints, and ACID transactions. Migrate the existing collections one module at a time.
**Alternative:** stay on MongoDB Atlas and use multi-document transactions for every money write. This is lower effort, but the integrity guarantees are weaker.

## D3: Hosting and background jobs
**Status:** accepted 2026-11-11: keep the free tier (outcome below) · **Context:** the Render free tier sleeps, so the app uses a keep-alive ping, and the cron jobs run inside the web process.
**Recommendation was:** use a paid web instance plus a separate worker process, or a managed cron, with a job lock.

## D4: Email and notification provider
**Status:** accepted 2026-11-11: Resend, set up later by the owner · Options were: Resend, Amazon SES, Brevo.

## D5: Single company or multi-tenant
**Status:** accepted 2026-11-11: single company now, multi-company planned · **Impact:** if this might become SaaS, put `organizationId` on every record from Phase 2 onward. Adding it later is expensive.

## D6: UI stack
**Status:** accepted 2026-11-11: full UI overhaul on a new stack · Keep SCSS modules and build an in-house design system, or move to Tailwind + shadcn/ui (Radix-based, with accessible primitives).

---

## Outcomes (2026-11-11)

### D1 → TypeScript, everywhere
- **Server:** convert every file to TypeScript with `strict` on. It runs with **`tsx`** (no build step), so Render's existing `npm install` and `npm start` keep working without any dashboard change. `tsc --noEmit` is the typecheck gate in CI. `tsx` is a runtime dependency, because Render may skip devDependencies.
- **Client:** moves to TypeScript as part of the D6 rebuild. New screens are written in `.tsx`; old `.jsx` screens are deleted as their replacements land.

### D2 → MongoDB stays
- Money stays as integer **naira** for now (current data). Kobo precision is revisited when the Phase 3 statutory payroll lands.
- Multi-document transactions are used where money moves **if** the deployment is a replica set (Atlas is). The code checks for support and falls back to idempotent sequential writes, which the existing services already are. Tests run on an in-memory replica set so the transaction path is exercised.
- Ledgers over counters (leave balances, deductions) stay the rule, compensating for weaker constraints.

### D3 → Render free tier stays
- Cron jobs stay in the web process, plus the keep-alive ping. Every job must stay **idempotent**, so a missed or doubled run can't corrupt data.
- Add a catch-up: on boot, run today's absent and weekend jobs if their time has passed (a sleeping instance can miss the scheduled run).
- Reassess when moving to multi-company or when any job takes more than a few seconds.

### D4 → Resend, later
- Build an `email` service with a provider interface now. The default provider **logs instead of sending** until `RESEND_API_KEY` is set, so features like password reset can ship and start working the moment the key is added.

### D5 → Single company, tenant-ready
- No per-request tenant scoping yet.
- Add an `Organization` model and an `organization` field on every top-level collection through one Mongoose plugin, defaulting to a single seeded organization. A migration script backfills existing rows. When multi-company arrives, the change is "scope queries by `req.user.organization`" instead of a data-model rewrite.

### D6 → Complete UI overhaul
- **Stack:** React 19 + TypeScript + Vite, **Tailwind CSS v4**, **Radix UI primitives** with shadcn-style components owned in the repo, **TanStack Query** (server state), **React Hook Form + zod** (forms, sharing validation rules with the server), **lucide-react** icons, Recharts for charts, sonner for toasts.
- **Approach:** a new design language (tokens, type scale, light and dark themes), a new app shell (sidebar, command palette, responsive mobile nav), then every screen rebuilt on it. URLs stay the same so links and bookmarks don't break.
- SCSS modules, iconsax and Chart.js are removed when the last old screen goes.
