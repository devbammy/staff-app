# Performance notes (Phase 4)

Checked 2026-11-14 against the seeded demo company (16 people, about 2,100 attendance rows), on the production client build.

## Database: indexes and query plans

**Method.** `server/scripts/query-plans.ts` turns on the MongoDB profiler for the in-memory demo database, runs the scheduled jobs once, and then lists every query that scanned a whole collection (`COLLSCAN`) while a script clicked through all 54 screens as each role.

**Result.** 49 query shapes scanned a collection. Indexes were added for the ones on collections that grow every working day with headcount:

| Collection | New index | Used by |
|---|---|---|
| attendances | `{ date, status }`, `{ overtimeStatus, date }` | day and month views, reports, absence and weekend jobs, overtime queue |
| leaves | `{ status, startDate, endDate }` | approval queues, "who's off" |
| leaveledgers | `{ year, leaveType }` | leave reports |
| payrolls | `{ month, status }` | month reports and checks |
| salaryhistories | `{ date }` | penalty reports |
| tasks | `{ assignedTo, status }` | my tasks, team tasks |
| appraisals | `{ staff, createdAt }`, `{ peers.reviewer }` | my reviews, peer feedback asks |
| employeedocuments | `{ expiresAt }` | expiry reminders |

The rest are small configuration collections (departments, holidays, policies, leave types, kiosks, review cycles) or the staff list, where a scan of a few hundred rows is cheaper than another index to maintain.

`server/tests/indexes.test.ts` runs `explain()` on 15 of the hot queries and fails if any falls back to a collection scan.

Mongoose builds missing indexes when the server starts (`autoIndex` is on). At this company's size that takes well under a second. For a much larger database, build them before deploying instead (`Model.syncIndexes()` from a one-off script) and turn `autoIndex` off.

## API

- Responses over 1 KB are gzipped (`compression`); repetitive JSON lists usually shrink to a fifth or less. Excel and PDF exports are already compressed and are left alone.
- Bodies are capped at 100 KB (also a security limit).

## Client bundle

| | Before | After |
|---|---|---|
| First load (JS + CSS, gzipped) | 212 KB | **183 KB** |
| Everything (all screens, gzipped) | 396 KB | 398 KB |

- Every screen is lazy-loaded. Libraries sit in long-cached vendor chunks, so a deploy only re-downloads app code.
- The sign-in, password and forced-change pages now load on demand, so the form libraries (zod, React Hook Form) aren't part of the first load for someone who is already signed in.
- Hashed assets are served with a one-year immutable cache on Vercel. The service worker caches them too, so a home-screen launch on a weak connection is quick.

## Free-tier note (D3)

The biggest delay staff will feel is Render's free tier waking from sleep (often 30 to 60 seconds after 15 minutes idle). The keep-alive ping reduces it during the day. The offline screen now says "The server is starting up. Try again in a moment" instead of failing silently. A paid instance removes the problem; the owner can decide after launch.
