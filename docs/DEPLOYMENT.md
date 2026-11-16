# Deployment: environment variables and settings

Everything you need to configure on **Render** (the API), **Vercel** (the client) and **GitHub** (nightly backups). For the release process, rollback and incidents, see [RUNBOOK.md](RUNBOOK.md).

> Never commit real values. Keep them in Render, Vercel, GitHub secrets and your password manager. Templates with placeholders: `server/.env.example`, `client/.env.example`.

## Render (API)

### Service settings

| Setting | Value |
|---|---|
| Root directory | `server` |
| Build command | `npm ci` |
| Start command | `npm start` (runs `tsx server.ts`; `node server.js` also works) |
| Health check path | `/api/health` (200 when the database is connected, 503 otherwise) |

### Required

The API won't start without the first two, and the rest are needed for it to work correctly in production.

| Variable | Value | Notes |
|---|---|---|
| `MONGO_URI` | MongoDB connection string | The **new production** database. The current one is a development database. |
| `JWT_SECRET` | Long random string | Use a **new** value for this release (it also retires any session cookies logged before Phase 4, SEC-17). Changing it later signs everyone out. |
| `NODE_ENV` | `production` | Turns on scheduled jobs, the keep-alive ping and secure cross-site cookies. |
| `FIELD_ENCRYPTION_KEY` | 32 random bytes, base64 | Encrypts bank and statutory numbers. Generate once (below), **store it offline**, and **never change it** once data exists, or those numbers become unreadable. Without it, those fields can't be saved. |
| `APP_URL` | Client URL, e.g. `https://staff.example.com` | No trailing slash. Used in password reset, invitation and notification email links. **Defaults to `http://localhost:5173`**, so emails would link to localhost if it's missing. |
| `CORS_ORIGINS` | Client URL(s), comma-separated | e.g. `https://staff.example.com,https://www.staff.example.com`. If unset, the built-in list is used (localhost, `startech-product-one.vercel.app`, `staff-startechone.com.ng` with and without `www`). |
| `ADMIN_EMAIL` | Email of the first super admin | Used **only on first boot** to create the account. |
| `ADMIN_PASSWORD` | Their first password | The account must change it at first sign-in. Ignored after the account exists. |
| `CLOUDINARY_NAME` | Cloudinary cloud name | Documents, receipts, policies and photos. |
| `CLOUDINARY_API_KEY` | Cloudinary API key | |
| `CLOUDINARY_SECRET_KEY` | Cloudinary API secret | |
| `PING_URL` | `https://<your-service>.onrender.com/keep-alive` | Keeps the free-tier instance awake. **Defaults to the old service URL** (`staff-management-r8is.onrender.com`), so set it if your service name is different. |

Generate the encryption key (run on your own computer, then paste it into Render):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

A long random `JWT_SECRET` can come from the same command with `64` instead of `32`.

### Email (set when you're ready to send real email)

| Variable | Value | Notes |
|---|---|---|
| `RESEND_API_KEY` | Resend API key | Without it, emails are only written to the logs (nothing is sent). |
| `EMAIL_FROM` | e.g. `StarTech Staff <no-reply@yourdomain.com>` | The domain must be verified in Resend. |

### Optional

| Variable | Default | Notes |
|---|---|---|
| `APP_ENV` | Falls back to `NODE_ENV` | Set `production` (or `staging`). Shown in `/api/health`. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. |
| `LOGIN_RATE_LIMIT` | `10` | Failed sign-ins per IP per 15 minutes. |
| `APPLY_RATE_LIMIT` | `5` | Careers applications per IP per hour. |
| `RUN_JOBS` | On when `NODE_ENV=production` | `false` stops the scheduled jobs (absences, penalties, accrual, report emails, retention) in this instance. Leave unset in production. |
| `KEEP_ALIVE` | On when `NODE_ENV=production` | `true` turns the ping on outside production. See the staging note below. |

### Don't set

| Variable | Why |
|---|---|
| `PORT` | Render sets it. |
| `RENDER_GIT_COMMIT` | Render sets it; `/api/health` shows the deployed commit from it (`GIT_COMMIT` elsewhere). |
| `EMAIL_REDIRECT_TO` | Staging only: it sends **every** email to one inbox. |
| `STORAGE_DRIVER` | Demo only (`memory`). On a server, photos would vanish on restart. It's ignored when `NODE_ENV=production`. |

## Vercel (client)

### Project settings

| Setting | Value |
|---|---|
| Root directory | `client` |
| Framework preset | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |

`client/vercel.json` already sends every path to the app (so deep links work) and sets cache headers for the service worker and assets.

### Environment variables

| Variable | Value | Notes |
|---|---|---|
| `VITE_BACKEND_URL` | `https://<your-service>.onrender.com/api` | **Required.** Must end in `/api`. |
| `VITE_APP_ENV` | Empty in production | Set `staging` only on a staging project: it shows a "Staging" bar and a `[Staging]` tab title. |

These are built into the app, so **redeploy on Vercel after changing them**.

## GitHub (nightly backups)

Repository → **Settings → Secrets and variables → Actions**. The workflow (`.github/workflows/backup.yml`) only runs from the default branch, so it starts after the merge to `main`.

| Secret | Value |
|---|---|
| `BACKUP_MONGO_URI` | Connection string for a **read-only** database user |
| `BACKUP_PASSPHRASE` | Long random passphrase. Keep a copy offline; without it the backups can't be restored. |

Details and the restore drill: [BACKUPS.md](BACKUPS.md).

## Staging (later)

A second Render service and Vercel project, set up as above, except:

| Variable | Staging value |
|---|---|
| `MONGO_URI` | A separate staging database, never production |
| `JWT_SECRET` | A different random value |
| `APP_ENV` | `staging` |
| `EMAIL_REDIRECT_TO` | A test inbox. **Required**, so staging never emails real staff. |
| `APP_URL`, `CORS_ORIGINS` | The staging client URL |
| `PING_URL` | The staging API's `/keep-alive` URL |
| `FIELD_ENCRYPTION_KEY` | Same as production **only** if you restore production data into staging; otherwise a new one |
| `VITE_APP_ENV` (Vercel) | `staging` |
| `VITE_BACKEND_URL` (Vercel) | The staging API URL, ending in `/api` |

> **Keep-alive on staging:** with `NODE_ENV=production`, the ping is always on. Setting `KEEP_ALIVE=false` does **not** turn it off. So set `PING_URL` to the staging URL, otherwise staging pings the production service.

## Before the first deploy

- [ ] New production `MONGO_URI`, with Render allowed in Atlas **Network Access**
- [ ] New `JWT_SECRET` and `FIELD_ENCRYPTION_KEY` (key also stored offline)
- [ ] `APP_URL`, `CORS_ORIGINS` and `PING_URL` match the real URLs
- [ ] `VITE_BACKEND_URL` on Vercel points at the Render API with `/api`
- [ ] Server and client deployed **together**
- [ ] `/api/health` shows `"status":"ok"` and the new `commit`
- [ ] Sign in as `ADMIN_EMAIL`, change the password and turn on two-step sign-in
- [ ] `APP_URL` is the final address before printing ID cards: the QR codes on printed cards point to it
- [ ] Only if you bring over people from an older database: give them staff numbers and ID cards once, with `TARGET_URI="<connection string>" npx tsx scripts/number-staff.ts` (from `server/`)

The rest of the launch checklist (settings, payroll rules, holidays, backups, data protection) is in [RUNBOOK.md](RUNBOOK.md#first-launch-of-the-hris-upgrade-owner-checklist).
