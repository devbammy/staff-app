# Backups and restore

Last drill: **2026-11-14** on the demo company (54 collections, 2,598 documents). Backup took 0.3 s (50 KB encrypted); restore into an empty database took 3 s; the app ran against the restored copy and every check passed, including decrypting stored identifiers.

## What protects the data

| Layer | What | Who sets it up |
|---|---|---|
| 1. Atlas backups | Snapshots by MongoDB Atlas. **The free M0 cluster has none.** Paid clusters take daily snapshots; M10 and up add point-in-time restore. | **Owner:** choose the cluster tier |
| 2. Nightly app backup | `.github/workflows/backup.yml` runs every night at 01:30 Lagos, writes one **encrypted** file and keeps it for 30 days as a GitHub artifact. Works on any tier. | **Owner:** add two secrets (below) |
| 3. Manual backup | `npm run backup` before risky changes: deploys with data changes, payroll config changes, bulk imports. | Whoever deploys |

Layer 2 is what makes the free tier safe enough to launch on. If Atlas is upgraded later, keep layer 2 anyway: it's a copy outside Atlas.

## One-time setup (owner)

1. **Read-only database user.** In Atlas → Database Access, add a user with the built-in `read` role on the app's database only. Copy its connection string.
2. **Passphrase.** Generate a long random passphrase (for example 6+ random words). **Store it offline as well** (password manager plus a sealed copy): without it, no backup can be opened.
3. **GitHub secrets.** Repository → Settings → Secrets and variables → Actions:
   - `BACKUP_MONGO_URI`: the read-only connection string
   - `BACKUP_PASSPHRASE`: the passphrase
4. Run the workflow once by hand (Actions → Database backup → Run workflow) and check an artifact appears.
5. GitHub pauses scheduled workflows in repositories with no activity for 60 days. If the repo goes quiet, open Actions now and then, or re-enable the workflow.

## Making a backup by hand

```bash
cd server
MONGO_URI="<read-only connection string>" BACKUP_PASSPHRASE="<passphrase>" npm run backup -- backups
```

This prints a summary and writes `backups/startech-YYYY-MM-DDTHH-MM.ndjson.gz.enc`. The script refuses to write an unencrypted file. `backups/` is git-ignored: **never commit or email backup files.**

## Restoring

Always restore into a **new, empty database** first, check it, then switch the app to it. Don't overwrite the live database in place unless you have to.

1. **Get the file:** download the artifact from the latest successful "Database backup" run (or use a manual backup).
2. **Restore into a fresh database** (same cluster, new database name, for example `startech_restore_20261114`). Use a user that can write to it:
   ```bash
   cd server
   TARGET_URI="mongodb+srv://…/startech_restore_20261114" BACKUP_PASSPHRASE="<passphrase>" \
     npm run restore -- path/to/startech-….ndjson.gz.enc
   ```
   It recreates indexes, inserts every document, and fails if any collection comes back short. It refuses to write into collections that already have data.
3. **Check it** with the real app code:
   ```bash
   TARGET_URI="…/startech_restore_20261114" FIELD_ENCRYPTION_KEY="<the production key>" npm run verify-restore
   ```
   Every line must say `ok`. `WRONG KEY` means the `FIELD_ENCRYPTION_KEY` doesn't match the one the data was written with. Find the right key before going further: bank details and statutory numbers can't be read without it.
4. **Switch:** on Render, set `MONGO_URI` to the restored database (the database name is part of the URI) and redeploy. Sign in and check today's attendance, the latest payroll run and the audit log.
5. **Afterwards:** record what happened in the runbook's incident log. Keep the old database untouched for at least a week in case something was missed.

Replacing a database in place (last resort) needs both flags, so it can't happen by accident:
```bash
TARGET_URI="…/<db>" BACKUP_PASSPHRASE="…" npm run restore -- <file> --drop --confirm=<db>
```

## What a backup does and doesn't include

- **Included:** every collection (people, profiles with encrypted identifiers still encrypted, attendance, leave, payroll, audit log, settings and the rest), with exact types and all indexes.
- **Not included:** files on Cloudinary (documents, CVs, receipts, sick notes). Cloudinary keeps them separately. **Owner:** check Cloudinary's backup option on your plan, or accept that a lost file must be re-uploaded.
- **Not included:** secrets (`JWT_SECRET`, `FIELD_ENCRYPTION_KEY`, Cloudinary and email keys). Keep them in a password manager. Losing `FIELD_ENCRYPTION_KEY` makes stored bank and statutory numbers unreadable, even from a backup.

## Restore drill (every 3 months)

1. Download last night's artifact.
2. Restore into `startech_drill_<date>` and run `verify-restore`.
3. Note the date, file size, time taken and any problems here.
4. Drop the drill database.

| Date | Backup | Restore | Result |
|---|---|---|---|
| 2026-11-14 | 50 KB, 0.3 s (demo data) | 3 s, 54 collections, 2,598 docs | All checks ok; wrong key and overwrite attempts refused |

The automated test `server/tests/backup.test.ts` repeats this drill on every CI run: it restores into an empty database and compares every document byte for byte.
