# Decision log

Each entry records the date, the decision, its status (`proposed`, `accepted`, or `superseded`), the context, the options considered, the outcome, and the consequences. Add entries in order and never rewrite an old one; supersede it with a new entry instead.

---

## D1: Language: TypeScript or JavaScript
**Status:** proposed · **Recommendation:** adopt TypeScript gradually, server first. Payroll and leave logic benefit most from types.

## D2: Database: MongoDB or PostgreSQL
**Status:** proposed · **Recommendation:** PostgreSQL + Prisma for the new modules (payroll, leave ledger, audit log). These need joins, constraints, and ACID transactions. Migrate the existing collections one module at a time.
**Alternative:** stay on MongoDB Atlas and use multi-document transactions for every money write. This is lower effort, but the integrity guarantees are weaker.

## D3: Hosting and background jobs
**Status:** proposed · **Context:** the Render free tier sleeps, so the app uses a keep-alive ping, and the cron jobs run inside the web process.
**Recommendation:** use a paid web instance plus a separate worker process, or a managed cron, with a job lock.

## D4: Email and notification provider
**Status:** proposed · Options: Resend, Amazon SES, Brevo.

## D5: Single company or multi-tenant
**Status:** proposed · **Impact:** if this might become SaaS, put `organizationId` on every record from Phase 2 onward. Adding it later is expensive.

## D6: UI stack
**Status:** proposed · Keep SCSS modules and build an in-house design system, or move to Tailwind + shadcn/ui (Radix-based, with accessible primitives).
