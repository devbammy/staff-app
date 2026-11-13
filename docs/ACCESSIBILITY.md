# Accessibility and mobile report (Phase 4)

Target: **WCAG 2.2 level AA**. Last checked 2026-11-14 on the production build (`vite build` + `vite preview`) against the seeded demo company.

## How it was checked

| Check | Tool | Scope | Result |
|---|---|---|---|
| Automated WCAG 2.0/2.1/2.2 A and AA rules | axe-core 4.10 in Chromium | 51 screens as staff, team lead, HR and finance, plus sign-in, forgot password and careers, in **light and dark** themes | **0 violations** |
| Reflow (1.4.10) | Playwright, every screen at **320px** and 390px | Same screens | No horizontal page scroll |
| Target size (2.5.8) | Script measuring buttons, links and controls under 24×24px | Same screens | Only exempt cases left (inline text links, checkboxes with a clickable label, the hidden skip link) |
| Keyboard | Playwright, keyboard only | Sign in, skip link, open and close a dialog | Works; focus is visible and returns to the opener |

## What was fixed

- **Contrast (1.4.3):** the amber "late / waiting" tone was 3.7:1 on its badge; it is now `#8f5a0a` (4.9:1 on the badge, 5.3:1 on the page). The sign-in brand panel kept white text on the light indigo in dark mode (2.6:1); it now uses a fixed deep indigo (`adire-deep`) in both themes.
- **Links in text (1.4.1):** links inside sentences are underlined, not just coloured.
- **Tabs (4.1.2):** two tab bars pointed `aria-controls` at panels that were never rendered (Tasks, Attendance admin). The content now sits in the active tab's panel.
- **Skip link (2.4.1):** "Skip to content" now moves focus into the main area (it used to land on `<body>`).
- **Focus order (2.4.3):** dialogs opened from state return focus to whatever opened them.
- **Focus not obscured (2.4.11):** scroll padding keeps focused items clear of the sticky top bar and the phone bottom navigation.
- **Reflow (1.4.10):** grid columns can shrink below their content, so truncated text and badges no longer widen the page on 320px phones. Badges never wrap inside their pill. The help desk deadlines table scrolls inside its card.

Earlier phases already provide: real buttons and links, labelled fields with errors linked by `aria-describedby`, Radix dialogs, menus and tabs, visible focus rings, reduced-motion support, a table view for every chart, and status shown with words as well as colour.

## Mobile and the installable app

- Every screen works at phone width. Staff get a bottom bar (Today, Tasks, Leave, Pay, More); dialogs open as bottom sheets.
- **Installable app (PWA):** `manifest.webmanifest`, icons from the brand mark (including a maskable one), and a small service worker (`public/sw.js`). Staff can "Add to home screen" and open straight to Today to clock in. Shortcuts: Clock in, Request leave.
- The service worker never caches API calls or personal data. Page loads go to the network first; offline, the app opens and says "Can't reach StarTech Staff. You need to be online to clock in." instead of sending people to sign in.
- On Vercel, `sw.js` and the manifest are served with `Cache-Control: no-cache` so updates arrive straight away (`client/vercel.json`).

## Not covered yet (owner)

- **Screen reader pass by a person:** NVDA with Firefox on Windows and VoiceOver on an iPhone, through clock-in, a leave request and reading a payslip. Automated tools catch roughly a third to a half of real problems.
- **Real devices:** one cheap Android phone on a slow connection, to confirm clock-in location prompts and install.
- Re-run the axe and reflow scripts after big UI changes; they're simple Playwright scripts and could be added to CI later.
