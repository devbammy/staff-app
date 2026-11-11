# StarTech Staff: client

React 19 + TypeScript + Vite, Tailwind CSS v4, Radix-based components, TanStack Query, React Hook Form + zod. Deployed on Vercel.

The design system (colour, type, the Day Ribbon, layout and voice) is documented in [`../docs/DESIGN.md`](../docs/DESIGN.md).

## Run
```bash
npm install
npm run dev        # http://localhost:5173, API from VITE_BACKEND_URL (.env)
npm run dev:demo   # against the in-memory demo API: run `npm run demo` in ../server first
npm run typecheck && npm run lint && npm test && npm run build
```
Sign-in uses the API's httpOnly session cookie. No tokens are stored in the browser.

## Layout
```
src/
  app/            router (lazy routes, session and permission guards), 404
  components/ui/  primitives: button, fields, badge, dialog, page (header, tabs, table…)
  components/shell/ app shell, navigation (role and permission aware), brand
  features/
    auth/         sign-in, password reset/change, session hooks
    attendance/   Day Ribbon, attendance hooks (clock-in uses device location)
    staff/        self-service screens (Today, Tasks, Leave, Pay, …)
    team/         team lead screens
    admin/        admin screens (People, Payroll, Settings, Audit log, …)
    helpdesk/     ticket conversation shared by staff and admin
    tasks/        task form shared by team leads and admin
  lib/            api client, types, Lagos-time formatting, theme
  styles/         Tailwind tokens (light and dark)
  test/           Vitest + Testing Library (API faked at fetch level)
```

## Conventions
- Business time is **Africa/Lagos**. Format dates and times with `lib/format.ts`, never `toLocaleString` without the zone.
- Use sentence case, and give buttons action names ("Approve leave"). Errors say what to do next. See DESIGN.md's voice section.
- Money is `formatNaira`. Pay screens hide amounts until the person chooses to show them.
- Admin screens appear in navigation and routes by **permission**, not by role (`can(session, 'payroll:manage')`).
