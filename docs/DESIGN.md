# Design system: StarTech Staff (Phase 2B)

## Brief, as understood
- **Subject:** StarTech One's internal staff portal and HR system (Abuja, Nigeria).
- **Audiences:**
  - **Staff,** mostly on phones, often standing at the office door. Their job: clock in, see today, check leave and pay.
  - **Team leads,** checking their team.
  - **HR and finance,** on desktops. Their job: clear what needs a decision (pending leave, payroll, absences, tickets) and keep records right.
- **The thing only this product has:** the workday clock. Clock-in opens at 08:30, you're late from 09:15, the door closes at 09:30, and absence is decided at 10:00. Money depends on those lines. The design makes that clock visible.

## The one bold element: the Day Ribbon
A horizontal track of the working morning, drawn to scale from 08:00 to 10:30 (from the current settings, so it moves when HR changes the times).

```
08:00        08:30          09:15     09:30       10:00     10:30
  ·············|▒▒▒▒ on time ▒▒▒|▓ late ▓|  closed  |  absent ··
                       ▲ you, 08:52             │ now
```
- **For staff,** it shows where "now" is and where they clocked in. "Can I still clock in, and will I be late?" is answered at a glance.
- **For admins,** the same ribbon becomes a dot plot of everyone's arrival times today. It shows arrival patterns directly, with no extra chart.
- It's the only place colour fills large areas. Everything else is ink on paper.

## Colour
Named tokens (CSS variables; Tailwind theme maps them). Status colours are **functional**: they always mean the same thing in the ribbon, badges, calendars and tables.

| Token | Light | Dark | Use |
|---|---|---|---|
| `ink` | `#17203D` | `#E7EAF5` | Text, icons |
| `paper` | `#F3F4F8` | `#0F1426` | App background |
| `surface` | `#FFFFFF` | `#171D33` | Panels, sheets, inputs |
| `line` | `#DADDEA` | `#2A3150` | Borders, dividers |
| `muted` | `#5D6584` | `#9AA3C2` | Secondary text |
| `adire` | `#2D3C99` | `#8E9BF0` | Brand and primary actions |
| `ontime` | `#1D7A55` | `#4FC08D` | Present / on time / paid |
| `late` | `#A86C0F` | `#E0A443` | Late / pending / warning |
| `absent` | `#B23A30` | `#F07B70` | Absent / rejected / danger |
| `leave` | `#6A4FA3` | `#B39DEB` | On leave |

**Why indigo:** *adire*, the indigo-dyed cloth of Abeokuta, is the most recognisable colour in Nigerian textile craft. It gives a brand colour rooted in place, not the generic SaaS blue. It's used flat. There are no gradients and no pattern wallpaper.

## Type
- **Schibsted Grotesk** (variable, self-hosted via Fontsource) is the only family. It's a sturdy newspaper grotesk with real character at large sizes, and stays plain at 14px.
- **Numbers** (times, naira, counts) use lining figures. Schibsted's tabular figures widen commas and colons, so they are not used; money columns are right-aligned instead.
- **Scale** (px): 12 / 14 / 16 / 20 / 26 / 34 / 44. UI body is 14 on desktop and 16 on mobile. Line-height 1.5 for body, 1.15 for display.
- **Weights:** 400 body, 560 labels and buttons, 700 display. Big numbers (today's time, net pay) are set large and light (500), not bold.
- **Case and characters:** sentence case everywhere. No all-caps labels, no eyebrow labels above headings, and no `→` glyphs on buttons.

## Layout
- **Shell (desktop):** a quiet left rail (240px, collapsible to icons) on `paper`, and content on a wide `paper` canvas. Active nav is an `adire` bar on the left edge plus bold text.
- **Shell (mobile):** a bottom tab bar for staff (Today · Tasks · Leave · Pay · More). There's no hamburger for the primary features.
- **Content is lists, not card grids.** Records are rows inside one surface, separated by hairlines. Surfaces exist only where they group things, and radius follows hierarchy:
  - sheets and dialogs 16
  - surfaces 12
  - inputs and buttons 10
  - badges full
- **Left-aligned throughout.** Money is right-aligned in tables.
- **One primary action per screen,** in `adire`. Destructive actions are never primary, and they confirm with a dialog that names the consequence.

```
Desktop                                   Mobile (staff)
┌────────┬──────────────────────────────┐ ┌──────────────────┐
│ rail   │ Good morning, Ada            │ │ Today            │
│        │ [ Day Ribbon ············· ] │ │ [ Day Ribbon ]   │
│ Today  │ [ Clock in ]  08:52 · on time│ │ [   Clock in   ] │
│ Tasks  │──────────────────────────────│ │ Needs you        │
│ Leave  │ Needs you        This month  │ │  · row           │
│ Pay    │  · row            present 18 │ │  · row           │
│ …      │  · row            late 2     │ ├──────────────────┤
└────────┴──────────────────────────────┘ │ ▢  ▢  ▢  ▢  ▢    │
                                          └──────────────────┘
```

## Motion
- **One orchestrated moment:** when the Today screen loads, the ribbon's "now" needle draws in from the left.
- **Everything else is a response to the user:** dialogs open, rows expand, a clock-in confirms with the needle snapping to the tick.
- `prefers-reduced-motion` disables all of it.

## Voice
- Plain, direct and specific, in sentence case.
- Buttons say what happens ("Clock in", "Approve leave", "Generate payroll"), and the result uses the same words ("Clocked in at 08:52", "Leave approved").
- **Errors** say what happened and what to do: "You're 1.4 km from the office. Clock-in works within 1 km."
- **Empty states** invite the next action.
- Money is shown as ₦ with thousands separators. Dates use `12 Jan 2030`, and times are 24-hour in Lagos time (`08:52`).

## Review against generic defaults (done before building)
- **Indigo:** first instinct was a generic product blue, which is a SaaS default. I changed it to adire indigo and kept it flat; meaning comes from the status palette.
- **Dashboard hero:** the default "big number tiles row" is out. The hero is the Day Ribbon, which carries real, decision-relevant information. Counts sit beside it as plain text.
- **Cards:** the default is identical rounded cards with soft shadows. Lists in surfaces with hairlines replace them, radii follow hierarchy, and there are no drop shadows except on floating layers (menus, dialogs).
- **Type:** Inter was the default, so it's Schibsted Grotesk with tabular figures. Display type is large and light, not heavy.
- **Chrome:** no all-caps eyebrows, no `A · B · C` meta strings in headings, no monospace labels.

## Quality floor
Responsive to 360px, visible focus rings (2px `adire` outline, offset 2), WCAG AA contrast for every text token pairing, keyboard-reachable everything, `prefers-reduced-motion` and `prefers-color-scheme` respected, and real `<button>`s everywhere.
