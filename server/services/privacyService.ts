import crypto from 'node:crypto';
import type { Request } from 'express';
import mongoose from 'mongoose';
import Staff from '../models/Staff.js';
import EmployeeProfile from '../models/EmployeeProfile.js';
import EmploymentEvent from '../models/EmploymentEvent.js';
import EmployeeDocument from '../models/EmployeeDocument.js';
import Attendance from '../models/Attendance.js';
import AttendanceCorrection from '../models/AttendanceCorrection.js';
import Leave from '../models/Leave.js';
import LeaveLedger from '../models/LeaveLedger.js';
import Payroll from '../models/Payroll.js';
import PayItem from '../models/PayItem.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Loan from '../models/Loan.js';
import Task from '../models/Task.js';
import Appraisal from '../models/Appraisal.js';
import Goal from '../models/Goal.js';
import Timesheet from '../models/Timesheet.js';
import ExpenseClaim from '../models/ExpenseClaim.js';
import Asset from '../models/Asset.js';
import Ticket from '../models/Ticket.js';
import { PolicyAck } from '../models/Policy.js';
import NotificationPreference from '../models/NotificationPreference.js';
import ProfileChangeRequest from '../models/ProfileChangeRequest.js';
import Candidate from '../models/Candidate.js';
import Application, { OPEN_STAGES } from '../models/Application.js';
import Interview from '../models/Interview.js';
import Offer from '../models/Offer.js';
import Checklist from '../models/Checklist.js';
import IdCard from '../models/IdCard.js';
import { photoBytes } from './photoService.js';
import { revokeCards } from './idCardService.js';
import DataRequest, {
  DATA_REQUEST_DAYS,
  type DataRequestType,
} from '../models/DataRequest.js';
import { AppError } from '../lib/errors.js';
import { decryptValue } from '../lib/crypto.js';
import { deletePrivateFile } from '../lib/storage.js';
import { logger } from '../lib/logger.js';
import { presentAppraisal } from './performanceService.js';
import { recordAudit, recordAuditSafe, SYSTEM_ACTOR } from './auditService.js';
import { notify } from './notifyService.js';
import { getSettings } from './settingsService.js';
import { withTransaction } from '../lib/transactions.js';
import type { Id } from '../types/common.js';

/**
 * Personal data rights and retention under the Nigeria Data Protection
 * Act 2023 [Phase 4].
 *
 * - Export: everything the system holds about a person, as one JSON file.
 * - Requests: access, correction, deletion or objection, answered by HR
 *   within 30 days.
 * - Retention: applicants who weren't hired lose their details after
 *   `retention.candidateMonths`; former employees are listed for
 *   anonymising after `retention.exitedYears`. Anonymising keeps the Staff
 *   row and its payroll/attendance history (statutory records) but removes
 *   who the person was. Nothing is hard-deleted.
 */

// ---------- export ----------

const INTERNAL_KEYS = new Set(['organization', '__v', 'password', 'twoFactor']);

/** Drop internal keys recursively (organization, __v, secrets). */
const clean = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(clean);
  if (v instanceof Date || v instanceof mongoose.Types.ObjectId) return v;
  if (v && typeof v === 'object') {
    if ((v as { _bsontype?: string })._bsontype) return String(v);
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => !INTERNAL_KEYS.has(k))
        .map(([k, x]) => [k, clean(x)]),
    );
  }
  return v;
};

const decryptProfile = (p: Record<string, unknown> | null) => {
  if (!p) return null;
  const reveal = (s: unknown) =>
    s && typeof s === 'object' && 'enc' in (s as object)
      ? decryptValue(s as { enc: string })
      : (s ?? null);
  const bank = p.bank as Record<string, unknown> | undefined;
  const pension = p.pension as Record<string, unknown> | undefined;
  return {
    ...p,
    bank: bank ? { ...bank, accountNumber: reveal(bank.accountNumber) } : undefined,
    pension: pension ? { ...pension, rsaPin: reveal(pension.rsaPin) } : undefined,
    taxId: reveal(p.taxId),
    nhfNumber: reveal(p.nhfNumber),
  };
};

/**
 * Everything held about one person. `forSelf` hides what the person can't
 * see in the app either (HR-only documents, unfinished manager reviews,
 * internal help desk notes); HR fulfilling an access request gets all of it
 * except other people's private notes.
 */
export const exportPersonData = async (
  staffId: Id,
  { forSelf }: { forSelf: boolean },
) => {
  const id = new mongoose.Types.ObjectId(String(staffId));
  const staff = await Staff.findById(id).populate('department', 'name').lean();
  if (!staff) throw new AppError('Staff not found', 404);
  const by = { staff: id };

  const [
    profile,
    events,
    documents,
    attendance,
    corrections,
    leave,
    ledger,
    payslips,
    payItems,
    penalties,
    loans,
    tasks,
    appraisals,
    goals,
    timesheets,
    expenses,
    assets,
    tickets,
    policyAcks,
    preferences,
    changeRequests,
    checklists,
    requests,
  ] = await Promise.all([
    EmployeeProfile.findOne(by).lean(),
    EmploymentEvent.find(by).sort({ effectiveDate: 1 }).lean(),
    EmployeeDocument.find(forSelf ? { ...by, visibleToEmployee: true } : by)
      .select(
        'category title originalName expiresAt createdAt archivedAt visibleToEmployee',
      )
      .lean(),
    Attendance.find(by).sort({ date: 1 }).lean(),
    AttendanceCorrection.find(by).lean(),
    Leave.find(by).sort({ startDate: 1 }).lean(),
    LeaveLedger.find(by).sort({ createdAt: 1 }).lean(),
    Payroll.find(by).sort({ month: 1 }).lean(),
    PayItem.find(by).lean(),
    SalaryHistory.find(by).sort({ date: 1 }).lean(),
    Loan.find(by).lean(),
    Task.find({ assignedTo: id }).lean(),
    Appraisal.find(by),
    Goal.find(by).lean(),
    Timesheet.find(by).lean(),
    ExpenseClaim.find(by).lean(),
    Asset.find({ $or: [{ assignedTo: id }, { 'history.staff': id }] })
      .select('tag name category assignedTo history')
      .lean(),
    Ticket.find({ createdBy: id }).lean(),
    PolicyAck.find(by).lean(),
    NotificationPreference.findOne(by).lean(),
    ProfileChangeRequest.find(by).lean(),
    Checklist.find(by).select('-exitInterview').lean(),
    DataRequest.find(by).lean(),
  ]);
  // ID cards without their verify codes; the photo itself as an image [ID cards]
  const idCards = await IdCard.find(by)
    .select('version status details issuedAt printedAt endedAt endReason')
    .sort({ version: 1 })
    .lean();
  let photo: { updatedAt: Date; image?: string; note?: string } | null = null;
  if (staff.photo) {
    photo = { updatedAt: staff.photo.updatedAt };
    try {
      photo.image = `data:image/jpeg;base64,${(await photoBytes(staff.photo, 'l')).toString('base64')}`;
    } catch {
      photo.note = 'The photo couldn’t be fetched just now. Download it again later.';
    }
  }

  // The person's own history only, from shared asset records
  const assetView = assets.map((a) => ({
    tag: a.tag,
    name: a.name,
    category: a.category,
    heldNow: String(a.assignedTo ?? '') === String(id),
    history: (a.history ?? []).filter((h) => String(h.staff ?? '') === String(id)),
  }));
  const ticketView = tickets.map((t) => ({
    ...t,
    messages: (t.messages ?? []).filter((m) => !m.internal),
  }));
  // Always the person's own view: unfinished manager reviews and peer
  // names belong to the review process, not the export
  const appraisalView = appraisals.map((a) => presentAppraisal(a, 'self', String(id)));

  return clean({
    generatedAt: new Date(),
    about:
      'Personal data StarTech One holds about you in StarTech Staff, under the Nigeria Data Protection Act 2023. Anonymous survey answers and feedback are not linked to anyone, so they cannot be included. Ask HR if anything is wrong or missing.',
    account: {
      ...staff,
      photo: undefined,
      twoFactorEnabled: Boolean(staff.twoFactorEnabled),
    },
    photo,
    idCards,
    profile: decryptProfile(profile as Record<string, unknown> | null),
    employmentHistory: events,
    documents,
    attendance,
    attendanceCorrections: corrections,
    leave,
    leaveBalanceLedger: ledger,
    payslips,
    payItems,
    penalties,
    loans,
    tasks,
    appraisals: appraisalView,
    goals,
    timesheets,
    expenseClaims: expenses,
    equipment: assetView,
    helpDeskTickets: ticketView,
    policyAcknowledgements: policyAcks,
    notificationPreferences: preferences,
    profileChangeRequests: changeRequests,
    checklists,
    dataRequests: requests,
  });
};

// ---------- requests ----------

export const createRequest = async (
  req: Request,
  input: { type: DataRequestType; details?: string },
) => {
  const open = await DataRequest.countDocuments({
    staff: req.staff!.id,
    status: 'open',
  });
  if (open >= 5)
    throw new AppError('You already have 5 open requests. HR will reply soon.');
  const doc = await DataRequest.create({
    staff: req.staff!.id,
    type: input.type,
    details: input.details,
    dueAt: new Date(Date.now() + DATA_REQUEST_DAYS * 86_400_000),
  });
  await recordAudit(req, {
    action: 'privacy.request',
    entity: { type: 'DataRequest', id: doc._id, label: input.type },
  });
  // Tell HR (people with privacy:manage)
  const hr = await Staff.find({
    adminRole: { $in: ['super_admin', 'hr_admin'] },
    status: { $ne: 'terminated' },
  })
    .select('_id')
    .lean();
  await notify(
    hr.map((h) => h._id),
    {
      category: 'approvals',
      title: `New data request (${input.type})`,
      body: `Answer by ${doc.dueAt.toISOString().slice(0, 10)}.`,
      link: '/admin/privacy',
    },
  );
  return doc;
};

export const myRequests = (staffId: Id) =>
  DataRequest.find({ staff: staffId }).sort({ createdAt: -1 }).lean();

export const listRequests = (status?: string) =>
  DataRequest.find(status ? { status } : {})
    .sort({ status: 1, dueAt: 1 })
    .populate('staff', 'name email department')
    .lean();

export const decideRequest = async (
  req: Request,
  id: string,
  input: { status: 'done' | 'refused'; response: string },
) => {
  const doc = await DataRequest.findById(id);
  if (!doc) throw new AppError('Request not found', 404);
  if (doc.status !== 'open') throw new AppError('This request has already been answered');
  const before = { status: doc.status };
  doc.set({
    status: input.status,
    response: input.response,
    handledBy: { id: req.staff!.id, name: req.staff!.name },
    handledAt: new Date(),
  });
  await doc.save();
  await recordAudit(req, {
    action: 'privacy.request_decided',
    entity: { type: 'DataRequest', id: doc._id, label: doc.type },
    before,
    after: { status: doc.status },
  });
  await notify([doc.staff], {
    category: 'approvals',
    title:
      input.status === 'done'
        ? 'Your data request is done'
        : 'Your data request was refused',
    body: input.response.slice(0, 300),
    link: '/staff/profile',
  });
  return doc;
};

// ---------- retention: applicants ----------

const anonEmail = (prefix: string, id: unknown) =>
  `${prefix}-${String(id)}@anonymised.invalid`;

/**
 * Applicants who weren't hired and have had no open application for
 * `candidateMonths`: name, contact details, CV, cover notes and interview
 * notes are removed. Stage history stays for hiring statistics.
 */
export const anonymiseOldCandidates = async (now = new Date()) => {
  const { candidateMonths } = (await getSettings()).retention;
  const cutoff = new Date(now.getTime() - candidateMonths * 30 * 86_400_000);

  const stillOpen = await Application.distinct('candidate', {
    $or: [{ stage: { $in: OPEN_STAGES } }, { updatedAt: { $gte: cutoff } }],
  });
  const due = await Candidate.find({
    staff: null,
    email: { $not: /@anonymised\.invalid$/ },
    updatedAt: { $lt: cutoff },
    _id: { $nin: stillOpen },
  });

  let done = 0;
  for (const c of due) {
    if (c.cv?.publicId) {
      const ok = await deletePrivateFile(c.cv);
      if (!ok)
        logger.warn({ candidate: String(c._id) }, 'CV file not deleted; will retry');
      if (!ok) continue;
    }
    const apps = await Application.find({ candidate: c._id }).select('_id');
    const appIds = apps.map((a) => a._id);
    await withTransaction(async (session) => {
      const opts = { session: session ?? undefined };
      await Candidate.updateOne(
        { _id: c._id },
        {
          $set: {
            name: 'Former applicant',
            email: anonEmail('applicant', c._id),
            cv: null,
          },
          $unset: { phone: 1, profileUrl: 1 },
        },
        opts,
      );
      await Application.updateMany(
        { _id: { $in: appIds } },
        {
          $set: { notes: [], 'history.$[].note': '' },
          $unset: { coverNote: 1, rejectionReason: 1 },
        },
        opts,
      );
      await Interview.updateMany(
        { application: { $in: appIds } },
        { $set: { 'scorecards.$[].notes': '' } },
        opts,
      );
      await Offer.updateMany(
        { application: { $in: appIds } },
        { $unset: { terms: 1, responseNote: 1 } },
        opts,
      );
    });
    done += 1;
  }
  if (done) {
    await recordAuditSafe(
      null,
      {
        action: 'privacy.candidates_anonymised',
        entity: { type: 'Candidate', label: `${done} applicants` },
        meta: { count: done, candidateMonths },
      },
      { actor: SYSTEM_ACTOR },
    );
  }
  return { candidates: done };
};

// ---------- retention: former employees ----------

/** Former employees past the retention period who still have personal details. */
export const dueForAnonymising = async (now = new Date()) => {
  const { exitedYears } = (await getSettings()).retention;
  const cutoff = new Date(now.getTime() - exitedYears * 365.25 * 86_400_000);
  return Staff.find({
    status: 'terminated',
    anonymisedAt: null,
    adminRole: null,
    $or: [
      { terminatedAt: { $lt: cutoff } },
      { terminatedAt: null, updatedAt: { $lt: cutoff } },
    ],
  })
    .select('name email jobTitle department terminatedAt')
    .populate('department', 'name')
    .sort({ terminatedAt: 1 })
    .lean();
};

/**
 * Remove who a former employee was, after the retention period. Keeps the
 * Staff row (pseudonymous) so payslips, tax and attendance records keep an
 * owner. Super admin only; cannot be undone; audited without personal data.
 */
export const anonymiseFormerEmployee = async (req: Request, staffId: string) => {
  const staff = await Staff.findById(staffId);
  if (!staff) throw new AppError('Staff not found', 404);
  if (staff.anonymisedAt) throw new AppError('Already anonymised');
  if (staff.status !== 'terminated') {
    throw new AppError('Only people who have left can be anonymised');
  }
  const due = await dueForAnonymising();
  if (!due.some((d) => String(d._id) === String(staff._id))) {
    const { exitedYears } = (await getSettings()).retention;
    throw new AppError(
      `Records are kept for ${exitedYears} years after someone leaves. This person isn't due yet.`,
    );
  }

  const docs = await EmployeeDocument.find({
    staff: staff._id,
    publicId: { $ne: 'removed' },
  });
  for (const d of docs) {
    const ok = await deletePrivateFile(d);
    if (!ok)
      throw new AppError('A document file couldn’t be deleted. Try again later.', 502);
  }
  if (staff.photo) {
    const ok = await deletePrivateFile({
      publicId: staff.photo.publicId,
      resourceType: 'image',
    });
    if (!ok) throw new AppError('The photo couldn’t be deleted. Try again later.', 502);
  }

  const pseudonym = `Former employee ${String(staff._id).slice(-6).toUpperCase()}`;
  await withTransaction(async (session) => {
    const opts = { session: session ?? undefined };
    await Staff.updateOne(
      { _id: staff._id },
      {
        $set: {
          name: pseudonym,
          email: anonEmail('former', staff._id),
          // Unusable password; the account is already closed
          password: crypto.randomBytes(32).toString('hex'),
          anonymisedAt: new Date(),
          twoFactorEnabled: false,
          documents: [],
        },
        $unset: {
          phone: 1,
          gender: 1,
          workLocation: 1,
          twoFactor: 1,
          passwordResetTokenHash: 1,
          passwordResetExpires: 1,
          photo: 1,
        },
      },
      opts,
    );
    // Cards stop verifying and no longer carry the name [ID cards]
    await IdCard.updateMany(
      { staff: staff._id },
      {
        $set: { 'details.name': pseudonym, 'details.photoVersion': null },
        $unset: { issuedBy: 1, printedBy: 1 },
      },
      opts,
    );
    await revokeCards(null, staff._id, 'Anonymised', session);
    await EmployeeProfile.deleteOne({ staff: staff._id }, opts);
    await EmployeeDocument.updateMany(
      { staff: staff._id },
      {
        $set: { title: 'Removed', publicId: 'removed', archivedAt: new Date() },
        $unset: { originalName: 1 },
      },
      opts,
    );
    await Checklist.updateMany(
      { staff: staff._id },
      { $unset: { exitInterview: 1 } },
      opts,
    );
    await ProfileChangeRequest.deleteMany({ staff: staff._id }, opts);
    await Candidate.updateMany(
      { staff: staff._id },
      {
        $set: { name: pseudonym, email: anonEmail('hired', staff._id), cv: null },
        $unset: { phone: 1, profileUrl: 1 },
      },
      opts,
    );
    await recordAudit(
      req,
      {
        action: 'privacy.anonymise',
        entity: { type: 'Staff', id: staff._id, label: pseudonym },
        meta: { documents: docs.length },
      },
      { session },
    );
  });
  return { name: pseudonym };
};

/** The daily retention job (applicants only; employees need a person). */
export const runRetention = async (now = new Date()) => anonymiseOldCandidates(now);
