# StarTech Staff

StarTech Staff is StarTech One's internal staff management portal, which is being upgraded into a full HR system (HRIS).

| | |
|---|---|
| `client/` | React 19 + Vite single-page app (Vercel) |
| `server/` | Express 5 + MongoDB API (Render) |
| `docs/` | Audit, architecture, decisions |

## Quick start
```bash
cp server/.env.example server/.env   # fill in values
cp client/.env.example client/.env
cd server && npm install && npm run dev
cd client && npm install && npm run dev   # http://localhost:5173
```

## Project docs
- [TASKS.md](TASKS.md): roadmap and progress
- [docs/AUDIT.md](docs/AUDIT.md): known bugs and recommended fixes
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): current and target design
- [docs/DECISIONS.md](docs/DECISIONS.md): decision log
- [Staff guide](docs/guides/STAFF-GUIDE.md) and [HR, finance and admin guide](docs/guides/HR-GUIDE.md)
- In the app, **Help → Docs** (`/docs`): how the system works, filtered to each person's screens (super admins and HR see everything)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): every environment variable for Render, Vercel and GitHub
- [docs/RUNBOOK.md](docs/RUNBOOK.md): deploying, staging, rollback, incidents, first launch
- [docs/DATA-PROTECTION.md](docs/DATA-PROTECTION.md), [docs/BACKUPS.md](docs/BACKUPS.md), [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md), [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- [CLAUDE.md](CLAUDE.md): contributor and AI-assistant conventions
