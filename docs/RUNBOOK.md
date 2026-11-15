# Runbook: running StarTech Staff

For whoever deploys and looks after the app. Keep it next to the password manager entry that holds the secrets.

## How it fits together

```
 Staff (phone/PC) ──► Vercel: client (React app, installable)
                          │  HTTPS, session cookie
                          ▼
                     Render: API (Express, scheduled jobs)
                       │                 │
                MongoDB Atlas      Cloudinary (private files)
                                   Resend (email, when enabled)
```

- **Client** (`client/`): static build on Vercel. `VITE_BACKEND_URL` points it at the API.
- **API** (`server/`): one Render web service. It also runs the scheduled jobs (absences, weekends, leave accrual, celebrations, report emails, retention). Jobs catch up when a sleeping free-tier instance wakes.
- **Database**: MongoDB Atlas. **Files**: Cloudinary. **Email**: Resend (logs only until `RESEND_API_KEY` is set).

## Environments

| | Production | Staging | Local |
|---|---|---|---|
| Client | Vercel project (production) | **Second Vercel project**, or Preview deployments of a `staging` branch | `npm run dev` / demo |
| API | Render service | **Second Render service** from the `staging` branch | `npm run demo` (in-memory) |
| Database | Atlas production database | **Separate database** (never the production one) | In-memory |
| Email | Real | `EMAIL_REDIRECT_TO` = one test inbox | Logged only |
| Marker | none | "Staging" pill, `[Staging]` tab title, `env: staging` in health | demo banner text |

### Setting up staging (owner, once)

1. **Database:** in Atlas, create a database `startech_staging` (same cluster is fine on paid tiers; a second free cluster otherwise) and a user for it.
2. **API:** in Render, **New → Web Service** from this repo, branch `staging`, root `server`, build `npm ci`, start `npm start`. Environment, copied from production except:
   - `MONGO_URI` → the staging database
   - `APP_ENV=staging`
   - `EMAIL_REDIRECT_TO=<a test inbox>` (**required**: staging must never email real staff)
   - `JWT_SECRET` → a **different** random value
   - `FIELD_ENCRYPTION_KEY` → the **same** as production only if staging will hold restored production data; otherwise a new one
   - `CORS_ORIGINS` and `APP_URL` → the staging client URL
   - `PING_URL` → the staging API's `/keep-alive` (with `NODE_ENV=production` the ping is always on; `KEEP_ALIVE=false` doesn't stop it)
   - Full list of variables: [DEPLOYMENT.md](DEPLOYMENT.md)
3. **Client:** in Vercel, a second project from this repo (root `client`), production branch `staging`, with `VITE_BACKEND_URL=<staging API>/api` and `VITE_APP_ENV=staging`.
4. **Data:** either let it start empty (the bootstrap admin is created from `ADMIN_EMAIL`/`ADMIN_PASSWORD`), or restore last night's production backup into it (`docs/BACKUPS.md`). Restored data contains real people: keep staging access to the same admins, with `EMAIL_REDIRECT_TO` set.

## Releasing

Normal flow: `feature branch → staging → main (production)`.

### Before deploying

- [ ] CI is green on the branch (typecheck, lint, tests, build, smoke, dependency audit).
- [ ] It ran on **staging** and someone clicked through the changed screens on a phone and a computer.
- [ ] Any change to data shape is **backward compatible** (new fields optional, nothing renamed or removed in the same release). See "Rollback" for why.
- [ ] If the release touches payroll, leave or attendance money rules: not during payroll week.
- [ ] A manual backup was taken if the release changes data (`npm run backup`).
- [ ] New environment variables are set on Render/Vercel **before** deploying.

### Deploying

1. Merge to `main`.
2. **Render** builds and deploys the API automatically (or **Manual Deploy → Deploy latest commit**).
3. Check `https://<api>/api/health` shows `"status":"ok"` and the new `commit`.
4. **Vercel** deploys the client. **Always deploy server and client together**: the client expects the matching API.
5. Smoke test (5 minutes): sign in, open Today, Leave, Pay; as HR open People, Leave, Payroll; check the bell. On a phone, open the installed app.

## Rollback

| What broke | Do this |
|---|---|
| **Client** (screens broken, API fine) | Vercel → Deployments → the previous good one → **Instant Rollback**. Takes seconds. |
| **API** (errors, crashes) | Render → the service → **Events** → previous good deploy → **Rollback**. Then roll the client back to the matching version too. Check `/api/health` shows the old `commit`. |
| **Both, after a release** | Roll back the API first, then the client. |
| **Bad data written** (wrong penalties, wrong payroll draft) | Don't restore the whole database for a few wrong rows. Fix through the app: attendance fixes, leave decisions, recalculating a draft payroll run, adjustments. The audit log shows exactly what changed. |
| **Data lost or corrupted widely** | Restore last night's backup into a **new** database, run `verify-restore`, point `MONGO_URI` at it (`docs/BACKUPS.md`). Anything written since the backup must be re-entered; the audit log of the old database helps. |

Why releases must be backward compatible: a rollback puts old code back on the **current** database. If a release renamed a field, the old code can't read the new rows. Add new fields first; remove old ones in a later release.

**Closed payroll months** are never edited, by code or by hand. Corrections go in the next month as one-off items.

## Incidents

Write each incident in the log at the end: what happened, when, impact, what fixed it, what to change.

### The app is slow or "can't reach the server"

- **Free tier:** Render puts the API to sleep after 15 minutes idle; the first request takes 30 to 60 seconds. The app shows "The server is starting up". The keep-alive ping reduces this in the day. A paid instance removes it.
- Check `/api/health`. `503 degraded / db disconnected` → Atlas: is the cluster paused, out of storage, or blocking Render's IP (Network Access)?
- Render → Logs: look for errors with `level: 50` (error) around the time.

### Nobody can clock in

1. Is it everyone or one office? Check **Settings → Office locations** (coordinates, radius) and **How clock-in proves someone is at the office**.
2. Office network method: has the office internet IP changed? Update it in Settings.
3. Phones refusing location: staff must allow location for the browser. As a fallback, use a **reception kiosk** or switch the method to "either".
4. If clock-in was impossible for a period, HR can approve fixes, or mark the day as a holiday (that clears absences and penalties).

### Wrong penalties or absences

Absences are created by the job after clock-in closes. If settings were wrong for a day: correct Settings, then approve fixes for affected people (or add a holiday for a company-wide problem). Penalties are reversed automatically unless that month's payroll is final.

### Someone is locked out

- **Wrong password 5 times:** locked for 15 minutes, then they can try again or use **Forgot your password?**.
- **Lost phone (two-step sign-in):** they use a recovery code; if none, a super admin opens their page and **resets two-step sign-in**.
- **The only super admin is locked out:** another super admin resets them. Keep at least two super admins.

### Suspected data breach

Examples: a laptop with an export or backup is lost, someone had access they shouldn't, a secret leaked.

1. **Contain:** remove the person's access (Admin access → None, or record an exit); rotate the leaked secret (below).
2. **Assess:** what data, how many people, since when. The audit log shows views of sensitive identifiers and exports.
3. **Notify:** under the NDPA, tell the **Nigeria Data Protection Commission within 72 hours** of becoming aware if people are likely to be at risk, and tell those people without undue delay if the risk is high. The owner decides; involve your lawyer or DPCO.
4. Record it in the incident log.

### Rotating secrets

| Secret | Effect of changing it | When |
|---|---|---|
| `JWT_SECRET` | Everyone is signed out | A leak, or after SEC-17 (session cookies were logged before Phase 4): **rotate once after the first deploy of this version** |
| `ADMIN_PASSWORD` | None after first boot | Not used after the first super admin exists |
| `CLOUDINARY_*`, `RESEND_API_KEY` | None if updated on Render at the same time | A leak, or a staff member with access leaves |
| Atlas user passwords | Update `MONGO_URI` (and the backup secret) at the same time | A leak, yearly |
| `BACKUP_PASSPHRASE` | Only new backups use the new one; keep the old one while old backups exist | A leak |
| **`FIELD_ENCRYPTION_KEY`** | **Never change it.** Stored bank and statutory numbers would become unreadable. | Never. If leaked, a re-encryption script is needed; ask a developer. |

## Scheduled jobs

| Job | When (Lagos) | What |
|---|---|---|
| Absences | Every 10 minutes on weekdays, after clock-in closes | Marks absences, records penalties |
| Weekends and holidays | Hourly at weekends | Marks rest days |
| Leave accrual | Daily (checked hourly) | Adds earned leave, carry-over and expiry |
| Celebrations | Daily from 08:00 (checked hourly) | Birthday and anniversary notes |
| Scheduled reports | Hourly, from 07:00 | Emails due reports |
| Retention | Daily (checked hourly) | Removes old applicants' details |
| Backup (GitHub Actions) | 01:30 daily | Encrypted backup, kept 30 days |

Each job runs once per day/period even if the server restarts; missed runs catch up when it wakes. To check a job ran: Render logs, or the `jobruns` collection (`job`, `key` = day, `status`).

## First launch of the HRIS upgrade (owner checklist)

This release replaces the old login and adds the HR modules. Do these in order:

1. **Database:** point `MONGO_URI` at the new production database (the current one is a development database).
2. **Render environment:** `NODE_ENV=production`, `JWT_SECRET` (new, random), `FIELD_ENCRYPTION_KEY` (generate once, store offline, never change), `ADMIN_EMAIL`/`ADMIN_PASSWORD` (first super admin), `APP_URL` (client URL), `CORS_ORIGINS`, `CLOUDINARY_*`, `RESEND_API_KEY` and `EMAIL_FROM` when email is ready, `APP_ENV=production`.
3. **Vercel environment:** `VITE_BACKEND_URL`.
4. Deploy **server and client together**.
5. Sign in as the bootstrap admin, change the password, **turn on two-step sign-in**, and make a second super admin.
6. **Settings:** attendance times, penalties, office locations, clock-in method, leave rules, retention periods.
7. **Payroll → Tax and statutory:** have your accountant check PAYE, pension and NHF before the first live run.
8. **Holidays:** add this year's holidays.
9. **Backups:** add the GitHub secrets and run the workflow once (`docs/BACKUPS.md`).
10. **Data protection:** the owner checklist in `docs/DATA-PROTECTION.md` (NDPC registration check, privacy notice, processor agreements).
11. Share the guides in `docs/guides/` with staff and HR.
12. After a week: rotate `JWT_SECRET` once (SEC-17), and decide whether to require two-step sign-in for all admins.

## Incident log

| Date | What happened | Impact | Fix | Follow-up |
|---|---|---|---|---|
| | | | | |
