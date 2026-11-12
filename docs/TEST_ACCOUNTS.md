# Test accounts

These exist **only** in the in-memory demo (`cd server && npm run demo`, port 5001) and in the automated tests. They are never created in a real database, and nothing is saved when the demo stops.

## Demo (`npm run demo`)

The password for every account is **`Demo-pass1`**. Every account signs in at the same `/login` page, and the role decides what you see.

| Name | Email | Access | Job role | Department |
|---|---|---|---|---|
| Ada Okafor | `ada@startech.demo` | Super admin (everything) | Team lead | Operations |
| Tunde Bakare | `tunde@startech.demo` | HR admin | Team lead | People |
| Ngozi Eze | `ngozi@startech.demo` | Finance | Team lead | Finance |
| Emeka Nwosu | `emeka@startech.demo` | — | Team lead | Engineering |
| Halima Bello | `halima@startech.demo` | — | Team lead | Design |
| Chidi Obi | `chidi@startech.demo` | — | Staff | Engineering |
| Funke Adeyemi | `funke@startech.demo` | — | Staff | Engineering |
| Musa Ibrahim | `musa@startech.demo` | — | Staff | Engineering |
| Kemi Alabi | `kemi@startech.demo` | — | Staff | Design |
| Ifeanyi Okeke | `ifeanyi@startech.demo` | — | Staff | Design |
| Zainab Yusuf | `zainab@startech.demo` | — | Staff | Operations |
| Segun Ojo | `segun@startech.demo` | — | Staff | Operations |
| Yemi Lawal | `yemi@startech.demo` | — | Staff | Finance |
| Grace Etim | `grace@startech.demo` | — | Staff | People |
| Amaka Chukwu | `amaka@startech.demo` | — | SIWES intern | Engineering |
| Bola Adebayo | `bola@startech.demo` | — | SIWES intern | Design |

To try each view, use one account per role:
- **Admin:** `ada` (super admin), `tunde` (HR admin) and `ngozi` (finance).
- **Team lead:** `emeka`.
- **Staff:** `chidi`.
- **Intern:** `amaka`.

The accounts are defined in `server/scripts/demo.ts`.

## Automated tests (`npm test`)

These are created fresh for each test and wiped afterwards:
- **Super admin:** `admin@test.local` / `admin-pass`, set in `server/vitest.config.ts` and seeded by `tests/setup.ts`.
- **Staff:** `staffN@test.local` / `password123`, from `createStaff()` in `tests/helpers.ts`.

## A real database (development or production)

There are no default accounts. On first boot the server creates one super admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `server/.env`, and asks for a new password at the first sign-in. That admin then creates everyone else from **People**.
