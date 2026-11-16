# Data protection (NDPA) review

Prepared 2026-11-14 during Phase 4. It describes what StarTech Staff stores, why, for how long, and how people's rights are handled under the **Nigeria Data Protection Act 2023 (NDPA)** and the Nigeria Data Protection Commission's (NDPC) implementation directive.

> **This is an engineering review, not legal advice.** Items marked **Owner** need a decision from StarTech One's management, ideally with a lawyer or a licensed Data Protection Compliance Organisation (DPCO).

## 1. What personal data the system holds

| Data | Whose | Why (lawful basis) | Where | Protection |
|---|---|---|---|---|
| Name, work email, phone, job, department, manager, start date | Staff | Employment contract | `Staff` | Role-based access |
| Date of birth, address, personal email, marital status, state of origin, emergency contacts, next of kin | Staff | Contract; vital interests (emergency contacts) | `EmployeeProfile` (separate collection, never in lists or sessions) | HR and finance only |
| Bank account, RSA PIN, tax ID, NHF number | Staff | Legal obligation (PAYE, pension, NHF) and contract (pay) | `EmployeeProfile` | **AES-256-GCM field encryption** (`FIELD_ENCRYPTION_KEY`); masked by default; every reveal audited |
| Salary, payslips, penalties, loans, expense claims | Staff | Contract; legal obligation (tax records) | `Payroll`, `SalaryHistory`, `PayItem`, `Loan`, `ExpenseClaim` | Payroll permissions; payslips final once locked |
| Attendance, clock-in location or network, timesheets | Staff | Contract; legitimate interest (working time) | `Attendance`, `Timesheet` | Location used only to check the office geofence |
| Leave, including sick leave and documents | Staff | Contract; legal obligation | `Leave`, private files | Sick notes are private files with 5-minute signed links |
| Reviews, goals, PIPs | Staff | Legitimate interest (performance management) | `Appraisal`, `Goal`, `Pip` | Manager review hidden from the person until done |
| Documents (contract, ID, certificates) | Staff | Contract; legal obligation | Cloudinary `authenticated` files | No public URLs; signed links; HR-only by default |
| Profile photo, staff number | Staff | Contract; legitimate interest (identification, site security) | `Staff.photo` (Cloudinary `authenticated`), `Staff.staffNumber` | Re-encoded on upload (removes phone location data); shown only to signed-in staff through the API; removed when a former employee is anonymised |
| ID cards (what was printed, when, verify code) | Staff | Legitimate interest (site security) | `IdCard` | The public QR check page shows photo, name, job title and department only while the card is valid, and nothing once it's replaced or the person leaves; codes are random and rate-limited; not included in exports |
| Sign-in data: password hash, failed attempts, 2FA secret | Staff | Security (legitimate interest) | `Staff` | bcrypt; 2FA secret encrypted; recovery codes hashed |
| Audit log | Staff, HR | Legal obligation and accountability | `AuditLog` (append-only) | Changed fields only; secrets redacted |
| Applicants: name, email, phone, CV, cover note, interview notes | Applicants | Steps before a contract, at their request | `Candidate`, `Application`, `Interview`, private CV files | Removed automatically after the retention period |
| Survey answers, anonymous feedback | Nobody (anonymous) | Legitimate interest | `SurveyResponse`, `Feedback` | Never linked to a person or exact time; excluded from request logs |

**Sensitive personal data** (NDPA: health, religion, ethnicity, biometrics and similar) is limited to: sick-leave reasons and documents (health), and state of origin (can indicate ethnicity). **Owner:** decide whether state of origin is needed; if not, stop collecting it. Ask staff not to put medical details in leave reasons; a document is enough.

## 2. People's rights and how the app handles them

| Right | How |
|---|---|
| Be informed | **Owner:** publish a staff privacy notice (policy acknowledgement in Policies can track who read it). The careers form already tells applicants what happens to their details and for how long. |
| Access and portability | **My profile → Your data → Download my data**: one JSON file with everything the person can see in the app (profile with identifiers readable, photo, ID cards, attendance, leave, payslips, reviews, tasks, expenses, equipment, tickets, requests). HR can download the full set for a formal request (Privacy page; needs `privacy:manage` and `staff:sensitive`). Both are audited. |
| Correction | Self-service profile changes (HR approves), or a data request. |
| Erasure, restriction, objection | A data request ("Delete something", "Stop using my data for something"). HR decides, because employment and tax law often require keeping records. The answer and reason are shown to the person. |
| Response time | Requests are due **30 days** after they are made; overdue ones are flagged on the Privacy page. HR is notified of each new request. |

## 3. Retention

Set in **Settings → Keeping personal data**.

| Data | Kept for | What happens |
|---|---|---|
| Applicants not hired | **12 months** after their last application closed (default) | A daily job removes name, contact details, CV file, cover note and interview notes. Stage history stays for hiring statistics. |
| Former employees | **6 years** after leaving (default) | Listed on **Privacy → Former employees**. A super admin anonymises them: name and email become a code name, ID cards are turned off, and phone, photo, personal profile, document files, exit interview and change requests are removed. Payslips, tax, pension and attendance records stay under the code name. This can't be undone and is audited without the old name. |
| Read notifications | 90 days | Removed automatically (database TTL). |
| Audit log | Kept | Needed for accountability. **Owner:** confirm a period, for example 6 years. |
| Payroll and tax records | At least 6 years | Never removed by the app. **Owner:** confirm with your accountant. |

Anonymising former employees is deliberately a person's decision, not a job, so nobody's records disappear by accident.

## 4. Security measures (summary)

- TLS everywhere (Render, Vercel). httpOnly, secure, `sameSite=none` session cookies; no tokens in the browser's JavaScript.
- Field-level AES-256-GCM for bank and statutory identifiers. MongoDB Atlas also encrypts storage at rest (**Owner:** confirm on your Atlas cluster).
- Role-based permissions on every admin route; two-step sign-in available, and can be required for admin roles.
- Lockout after 5 failed attempts; rate limits on sign-in and the public careers form.
- Logs never contain cookies, passwords, codes or identifiers. **Fixed in this review:** the session cookie was being written to request logs in the `Set-Cookie` response header (SEC-17).
- Append-only audit log of every HR, money and security change.
- Private files only through signed, short-lived links.

## 5. Processors and where data goes

| Service | Used for | Data | Location |
|---|---|---|---|
| MongoDB Atlas | Database | Everything above | **Owner:** check the cluster region |
| Render | API hosting | Passes through; request logs | Region chosen at setup |
| Vercel | Web app hosting | No personal data stored | Global edge |
| Cloudinary | Private files | Documents, CVs, receipts, sick notes, profile photos | **Owner:** check account region |
| Resend (when enabled) | Email | Names, emails, message content | US |

These are transfers outside Nigeria. The NDPA allows them where the destination gives adequate protection or appropriate safeguards are in place (for example contract terms with the provider). **Owner:** keep each provider's data processing agreement on file.

## 6. Owner checklist

1. **Registration and DPO:** check with the NDPC (or a DPCO) whether StarTech One counts as a data controller "of major importance" and must register and appoint a Data Protection Officer.
2. **Privacy notice for staff:** publish it in Policies and ask everyone to acknowledge it.
3. **Confirm retention periods** in Settings with your lawyer or accountant (applicants, former employees, audit log).
4. **Breach plan:** the NDPA expects the Commission to be told within 72 hours of becoming aware of a breach that is likely to put people at risk, and the people affected told without undue delay where the risk is high. The runbook (Phase 4) will include the steps; name who makes the call.
5. **Processor agreements and regions** for Atlas, Render, Cloudinary and Resend (section 5).
6. **State of origin:** keep collecting it only if there is a reason.
7. **Annual audit:** the NDPC expects some controllers to file a compliance audit each year; check whether that applies.
