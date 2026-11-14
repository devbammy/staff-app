# StarTech Staff: guide for HR, finance and admins

This guide covers the **Administration** section. For clocking in, leave requests and other everyday things, see the [staff guide](STAFF-GUIDE.md).

## Who can do what

Admin access is given per person on their page under **People → (person) → Admin access**.

| Role | Can |
|---|---|
| **HR** | People, departments, attendance, working time, leave, performance, hiring, assets, help desk, announcements, engagement, reports, audit log, privacy requests, settings. Sees bank and statutory numbers. Reads payroll, can't run it. |
| **Finance** | Runs payroll, pays expense claims, sees bank and statutory numbers, approves hiring budgets. |
| **Super admin** | Everything, plus giving admin access, resetting someone's two-step sign-in and anonymising former employees. Keep this to one or two people. |

Every change to people, money, leave, attendance or security is recorded in the **Audit log** with who did it and when.

**Two-step sign-in:** everyone with admin access should turn it on (your name → **Sign-in security**). Once all admins have, a super admin can require it under **Settings → Sign-in security**.

---

## People

### Adding someone

- **People → Add person** for one new starter. They get an email to set their password.
- **Import** to add many at once from a spreadsheet. The file is checked first; nothing is saved until every row is correct.
- New hires from **Hiring** are added for you when you record that they accepted an offer (see Hiring below).

### Changes over time

Open a person and use **Record change** for anything with a date: confirmation after probation, promotion, transfer, suspension, return, exit or rejoining. Each change keeps a dated history. The **Coming up in the next 30 days** panel on **People** reminds you of probation end dates.

- **Exits:** **Record change → exit** closes the account and stops attendance and payroll from the date given. Never delete people; their records must be kept.
- **Personal and statutory details** (bank, RSA PIN, tax ID, NHF) are under **Personal** and **Tax and statutory**. Numbers are masked; tap to reveal (each reveal is recorded).
- **Change requests** from staff (new address, new bank account) appear under **People → Change requests**. Check them and approve or reject.
- **Documents:** upload contracts, IDs and certificates to the person's **Documents** tab. They're private; choose whether the person can see each one. Set an expiry date for things like work permits to get a reminder.
- **Salary structure:** on the person's page (basic, housing, transport, allowances). Finance and HR can edit it.

### Departments

**Departments** sets team leads and members. A team lead approves their team's leave, fixes and expenses first. Change a department's lead here before someone who leads it leaves.

---

## Attendance and working time

- **Attendance:** **One day** for a daily register, **Whole month** for a person or everyone. **Export to Excel** for records.
- **Working time:**
  - **Schedules:** working days per department or person (office, remote or off). Without one, the standard week in Settings applies.
  - **Holidays:** Nigerian public holidays. **Add Nigeria’s public holidays** adds the fixed dates plus Good Friday and Easter Monday. Add Eid and Mawlid by hand once announced. Adding a holiday after the day clears that day's absences and penalties (except in months already paid).
  - **Reception kiosks:** set up a tablet at reception that shows a changing QR code for clock-in.
  - **Approvals:** attendance fixes, overtime and timesheets for everyone. Team leads handle their own teams; you see anything waiting.

Times, penalties, office locations and the clock-in method (location, office network, or both) are in **Settings**.

---

## Leave

**Leave** has tabs for **Waiting** (your queue), **All requests**, **Calendar**, **Balances** and **Leave types**.

- Requests reach you after the team lead approves. **Approve leave** or **Reject** with a reply. Approving clears absences and penalties for those days, unless that month's payroll is final.
- **Balances:** each person's days by type. Adjust a balance with a reason (for example days carried over by agreement); adjustments are added, never edited.
- **Leave types:** days per year, who's eligible, whether a document is needed, carry-over and how far back requests can go.
- **Recall or early return:** open an approved leave and record the return date; unused days go back to their balance.

---

## Payroll (finance)

**Payroll → Payroll runs**, one run per month:

1. **Start payroll for (month)** creates a draft for everyone active, using salary structures, penalties, loans, one-off items and approved expenses.
2. Check the draft. Changes to attendance, leave or one-off items update it; use **Recalculate** to refresh.
3. **Send for review.**
4. **Someone else** (not the person who prepared it) opens the run, confirms the tax and statutory rules are current (**Confirm these rules**) and clicks **Approve payroll**.
5. Pay salaries from the bank. **Bank schedule** and **Download schedules** give you the bank, pension, PAYE and NHF files.
6. **Mark paid and close.** Payslips are emailed to everyone and appear under **Pay**. The month is now final.

Also under Payroll:

- **One-off items:** bonuses, arrears or deductions for a month.
- **Loans and advances:** amount and monthly repayment; repayments come off each payslip automatically.
- **Tax and statutory:** PAYE bands, pension and NHF rates. **Change the rules** saves a new version; each run records the version it used. **Have your accountant check these before the first live payroll.**
- **Mistakes after a month is closed:** never edit a closed month. Add a one-off item in the next month instead.

**Expenses:** after a team lead approves a claim, finance approves it and it's added to the next open payroll as a tax-free refund.

---

## Performance

- **Review cycles:** choose a **Template** (questions and rating scale), the people included and the dates, then **Launch cycle**. Each person writes a self-review, then their manager reviews them, then HR calibrates and closes. People see their result once it's closed.
- **Goals:** people, their managers and HR can set goals with measurable results.
- **Improvement plans:** a structured plan with dates, run by the line manager or HR.
- **Monthly check-ins:** short regular reviews.

---

## Hiring and onboarding

1. A team lead or HR makes a **Request to hire** and sends it for approval. Approvers (finance or a super admin) can't approve their own.
2. Open the approved job to the public **careers page**, or keep it internal.
3. Applicants move through stages: applied, screening, interview, offer. Schedule interviews; interviewers add scorecards.
4. Make an offer and generate the letter. When they accept, **Record acceptance**. The person is created, added to their department, gets a joining checklist and receives an email to set their password.
- **Checklists:** joining and leaving tasks, each owned by HR, IT, the manager, a buddy, finance or the employee. **Start offboarding** when someone resigns. The exit interview is visible to HR only.

---

## Assets

**Assets** is the equipment register. **Add equipment**, assign it to someone (they confirm with **I have it**), and record returns, repairs and retirements. Nothing is ever deleted; each item keeps its full history. When someone leaves, returning their last item ticks the "return equipment" step of their leaving checklist.

---

## Communication and engagement

- **Announcements → New announcement:** choose who receives it (everyone, chosen departments, or staff, team leads or SIWES) and whether people must confirm they've read it. You can see who has.
- **Policies:** upload a policy and ask people to acknowledge it; new versions ask again.
- **Engagement:**
  - **Surveys:** short anonymous pulse surveys. Results only show once enough people have answered (set in Settings), so nobody can be singled out.
  - **Anonymous feedback:** read and reply. You never see who sent it.
  - Birthdays and work anniversaries are posted automatically each morning.
- **Help desk:** tickets from staff, with response and resolution targets by priority. Use internal notes for things the person shouldn't see.

---

## Reports

- **Analytics:** headcount, joiners and leavers, attendance, leave and (with payroll access) pay trends, overall and per department. Every chart has a table view. Export to **Excel** or **PDF**.
- **Scheduled emails:** send a report weekly or monthly to chosen people. Payroll figures are only included if every recipient is allowed to see them.
- **Audit log:** search who changed what. It can't be edited.

---

## Privacy (data protection)

Under the Nigeria Data Protection Act, staff can ask about their personal data from their profile.

- **Privacy → Requests:** answer within **30 days** (overdue ones show in red). For a request for a copy, **Download their data**, send it to them securely (not to a shared inbox), then **Answer**. If you refuse (for example tax records that must be kept), say why.
- **Privacy → Former employees:** people who left longer ago than the retention period. A super admin can **Anonymise** them: their name, contact details, personal profile and documents are removed for good, while payslips and attendance stay under a code name.
- Applicants who weren't hired lose their details automatically after the period in **Settings → Keeping personal data**.

See `docs/DATA-PROTECTION.md` for the full review and the owner checklist.

---

## Settings

**Settings** holds the rules the system applies automatically. Every change is recorded in the audit log.

| Section | What it controls |
|---|---|
| Clock-in and penalties | Clock-in opens, late after, clock-in closes, penalties for late and absent, overtime, how far back fixes can go |
| How clock-in proves someone is at the office | Location, office network, either, or both |
| Office locations | Offices and the radius for location clock-in |
| Leave rules | Backdating rules, longest request |
| Help desk and surveys | Response and resolution targets; minimum answers before survey results show |
| Expense claims | Receipt needed above (₦); oldest expense that can be claimed |
| Sign-in security | Require two-step sign-in for admin roles |
| Keeping personal data | How long applicants' and former employees' details are kept |

---

## Monthly routine (suggested)

| When | What |
|---|---|
| Every morning | Approvals waiting (leave, fixes, change requests), help desk |
| Before payroll | Check attendance fixes and leave are decided for the month; check new starters' and leavers' dates and bank details |
| Payroll week | Start payroll → check → send for review → second person approves → pay → mark paid and close |
| Monthly | Probation reminders, expiring documents, privacy requests, open checklists |
| Every 3 months | Restore drill (see `docs/BACKUPS.md`); review who has admin access |
