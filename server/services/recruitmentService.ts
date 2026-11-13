import crypto from 'node:crypto';
import type { Request } from 'express';
import Application, { OPEN_STAGES, type Stage } from '../models/Application.js';
import Candidate from '../models/Candidate.js';
import Department from '../models/Department.js';
import Interview from '../models/Interview.js';
import Offer from '../models/Offer.js';
import Requisition from '../models/Requisition.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { sendEmail } from '../lib/email.js';
import { uploadPrivateFile } from '../lib/storage.js';
import { addMonths, workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { issuePasswordLink } from './authService.js';
import { createChecklist } from './checklistService.js';
import { setStaffDepartment } from './departmentService.js';
import { assertValidManager, initialStage, recordHire } from './employmentService.js';
import { offerLetterPdf } from './offerLetterPdf.js';
import type { Id } from '../types/common.js';

/**
 * Recruitment [3.6]: requisitions (with approval), candidates and their
 * applications, interviews with scorecards, offers, and hiring (which
 * creates the staff record and an onboarding checklist).
 *
 * Who does what:
 * - HR (`recruitment:manage`): everything except approving.
 * - Approvers (`recruitment:approve`: super admin, finance): approve or
 *   reject requisitions, never their own.
 * - Team leads: raise requisitions for their department; as hiring manager
 *   they follow its candidates, schedule interviews and move stages.
 * - Interviewers: their interviews and scorecards.
 * - Anyone: refer someone to an open job.
 */
export const COMPANY = 'StarTech One Nigeria Limited';
const INVITE_DAYS = 7;

const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });
export const isRecruiter = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'recruitment:manage');
export const isApprover = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'recruitment:approve');

type RequisitionDoc = InstanceType<typeof Requisition>;
type ApplicationDoc = InstanceType<typeof Application>;

/** The hiring manager or the person who raised it. */
export const isOwner = (
  req: Request,
  r: Pick<RequisitionDoc, 'hiringManager' | 'requestedBy'>,
) =>
  (r.hiringManager != null && String(r.hiringManager) === req.staff!.id) ||
  (r.requestedBy?.id != null && String(r.requestedBy.id) === req.staff!.id);

export const canFollow = (req: Request, r: RequisitionDoc) =>
  isRecruiter(req) || isApprover(req) || isOwner(req, r);

const canRun = (req: Request, r: RequisitionDoc) => isRecruiter(req) || isOwner(req, r);

export const requisitionOr404 = async (id: Id) => {
  const r = await Requisition.findById(id);
  if (!r) throw new AppError('Job not found', 404);
  return r;
};

// ===================== requisitions =====================

export interface RequisitionInput {
  title: string;
  department: string;
  hiringManager?: string | null;
  headcount: number;
  employmentType: string;
  grade?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  location?: string | null;
  reason: 'new_role' | 'replacement';
  justification?: string | null;
  description?: string | null;
  requirements?: string | null;
}

const checkRequisition = async (req: Request, input: RequisitionInput) => {
  if (!(await Department.exists({ _id: input.department }))) {
    throw new AppError('Department not found');
  }
  // Team leads raise requests for the department they lead
  if (!isRecruiter(req)) {
    const led = await Department.exists({
      _id: input.department,
      teamLead: req.staff!.id,
    });
    if (!led) throw new AppError('You can raise requests for your own department', 403);
  }
  if (
    input.salaryMin != null &&
    input.salaryMax != null &&
    input.salaryMax < input.salaryMin
  ) {
    throw new AppError('The top of the salary range is below the bottom');
  }
  if (input.hiringManager) {
    const m = await Staff.exists({
      _id: input.hiringManager,
      status: { $ne: 'terminated' },
    });
    if (!m) throw new AppError('Hiring manager not found');
  }
};

export const createRequisition = async (
  req: Request,
  input: RequisitionInput & { submit?: boolean },
) => {
  await checkRequisition(req, input);
  const { submit, ...fields } = input;
  const r = await Requisition.create({
    ...fields,
    hiringManager: fields.hiringManager ?? (isRecruiter(req) ? null : req.staff!.id),
    requestedBy: actor(req),
    status: submit ? 'pending' : 'draft',
  });
  await recordAudit(req, {
    action: 'recruitment.requisition_create',
    entity: { type: 'Requisition', id: r._id, label: r.title },
    after: {
      headcount: r.headcount,
      salaryMin: r.salaryMin,
      salaryMax: r.salaryMax,
      status: r.status,
    },
  });
  if (submit) await notifyApprovers(r);
  return r;
};

/** Before approval the requester (or HR) can change anything; after, HR edits the posting. */
export const updateRequisition = async (
  req: Request,
  id: Id,
  input: RequisitionInput,
) => {
  const r = await requisitionOr404(id);
  if (!canRun(req, r)) throw new AppError('Job not found', 404);
  const before = {
    title: r.title,
    headcount: r.headcount,
    salaryMin: r.salaryMin,
    salaryMax: r.salaryMax,
  };
  if (['draft', 'rejected'].includes(r.status)) {
    await checkRequisition(req, input);
    r.set(input);
  } else {
    if (!isRecruiter(req)) throw new AppError('Only HR can change an approved job');
    // Budget and headcount were approved: only the posting text can change
    r.set({
      title: input.title,
      description: input.description,
      requirements: input.requirements,
      location: input.location,
      hiringManager: input.hiringManager ?? r.hiringManager,
    });
  }
  await r.save();
  await recordAudit(req, {
    action: 'recruitment.requisition_update',
    entity: { type: 'Requisition', id: r._id, label: r.title },
    before,
    after: {
      title: r.title,
      headcount: r.headcount,
      salaryMin: r.salaryMin,
      salaryMax: r.salaryMax,
    },
  });
  return r;
};

const notifyApprovers = async (r: RequisitionDoc) => {
  const approvers = await Staff.find({
    adminRole: { $in: ['super_admin', 'finance'] },
    status: { $ne: 'terminated' },
  })
    .select('email name')
    .lean();
  for (const a of approvers) {
    if (String(a._id) === String(r.requestedBy?.id)) continue;
    void sendEmail({
      to: a.email,
      subject: `Approve a hire: ${r.title}`,
      text: `Hello ${a.name.split(' ')[0]},\n\n${r.requestedBy?.name ?? 'Someone'} asked to hire ${r.headcount} × ${r.title}. Review it under Hiring in StarTech Staff.\n\nStarTech Staff`,
    });
  }
};

export const submitRequisition = async (req: Request, id: Id) => {
  const r = await requisitionOr404(id);
  if (!canRun(req, r)) throw new AppError('Job not found', 404);
  if (!['draft', 'rejected'].includes(r.status))
    throw new AppError('This request has been sent');
  r.status = 'pending';
  r.set('decision', undefined);
  await r.save();
  await recordAudit(req, {
    action: 'recruitment.requisition_submit',
    entity: { type: 'Requisition', id: r._id, label: r.title },
  });
  await notifyApprovers(r);
  return r;
};

export const decideRequisition = async (
  req: Request,
  id: Id,
  decision: 'approved' | 'rejected',
  note?: string | null,
) => {
  if (!isApprover(req)) throw new AppError('Only an approver can decide', 403);
  const r = await requisitionOr404(id);
  if (r.status !== 'pending')
    throw new AppError('This request isn’t waiting for approval');
  if (String(r.requestedBy?.id) === req.staff!.id) {
    throw new AppError('Someone else must approve a request you raised');
  }
  r.status = decision;
  r.set('decision', { by: actor(req), at: new Date(), note: note ?? undefined });
  await r.save();
  await recordAudit(req, {
    action: `recruitment.requisition_${decision === 'approved' ? 'approve' : 'reject'}`,
    entity: { type: 'Requisition', id: r._id, label: r.title },
    before: { status: 'pending' },
    after: { status: decision, note: note ?? null },
  });
  const requester = r.requestedBy?.id
    ? await Staff.findById(r.requestedBy.id).select('email name').lean()
    : null;
  if (requester) {
    void sendEmail({
      to: requester.email,
      subject: `${r.title}: ${decision === 'approved' ? 'approved' : 'not approved'}`,
      text: `Hello ${requester.name.split(' ')[0]},\n\nYour request to hire ${r.title} was ${decision === 'approved' ? 'approved. HR will post it.' : 'not approved'}${note ? `: ${note}` : '.'}\n\nStarTech Staff`,
    });
  }
  return r;
};

const slugFor = async (title: string) => {
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'job';
  for (;;) {
    const slug = `${base}-${crypto.randomBytes(3).toString('hex')}`;
    if (!(await Requisition.exists({ slug }))) return slug;
  }
};

/** HR opens an approved job for applications, optionally on the careers page. */
export const publishRequisition = async (req: Request, id: Id, isPublic: boolean) => {
  if (!isRecruiter(req)) throw new AppError('Only HR can post a job', 403);
  const r = await requisitionOr404(id);
  if (!['approved', 'on_hold', 'open'].includes(r.status)) {
    throw new AppError('Only an approved job can be posted');
  }
  const from = r.status;
  r.set({
    status: 'open',
    public: isPublic,
    slug: r.slug ?? (await slugFor(r.title)),
    postedAt: r.postedAt ?? new Date(),
  });
  await r.save();
  await recordAudit(req, {
    action: 'recruitment.requisition_post',
    entity: { type: 'Requisition', id: r._id, label: r.title },
    before: { status: from },
    after: { status: 'open', public: isPublic },
  });
  return r;
};

export const setRequisitionStatus = async (
  req: Request,
  id: Id,
  to: 'on_hold' | 'closed',
) => {
  if (!isRecruiter(req)) throw new AppError('Only HR can change this', 403);
  const r = await requisitionOr404(id);
  const allowed: Record<string, string[]> = {
    on_hold: ['open'],
    closed: ['draft', 'pending', 'approved', 'rejected', 'open', 'on_hold', 'filled'],
  };
  if (!allowed[to].includes(r.status)) throw new AppError('Not possible from here');
  const from = r.status;
  r.status = to;
  if (to === 'closed') r.closedAt = new Date();
  await r.save();
  await recordAudit(req, {
    action: `recruitment.requisition_${to === 'closed' ? 'close' : 'hold'}`,
    entity: { type: 'Requisition', id: r._id, label: r.title },
    before: { status: from },
    after: { status: to },
  });
  return r;
};

// ===================== candidates and applications =====================

interface CandidateInput {
  name: string;
  email: string;
  phone?: string | null;
  profileUrl?: string | null;
  coverNote?: string | null;
  source?: 'careers' | 'referral' | 'agency' | 'direct' | 'internal';
}

const attachCv = async (file: Express.Multer.File | undefined) =>
  file
    ? {
        ...(await uploadPrivateFile(file.path, 'recruitment-cvs')),
        originalName: file.originalname.slice(0, 200),
      }
    : null;

/** Find-or-create the candidate by email, then add the application. */
const applyTo = async (
  r: RequisitionDoc,
  input: CandidateInput,
  file: Express.Multer.File | undefined,
  by: { id: string; name: string } | null,
  referredBy: string | null,
) => {
  const email = input.email.trim().toLowerCase();
  let candidate = await Candidate.findOne({ email });
  if (
    candidate &&
    (await Application.exists({ requisition: r._id, candidate: candidate._id }))
  ) {
    throw new AppError('This person has already applied for this job');
  }
  const cv = await attachCv(file);
  if (!candidate) {
    candidate = await Candidate.create({
      name: input.name,
      email,
      phone: input.phone ?? undefined,
      profileUrl: input.profileUrl ?? undefined,
      source: input.source ?? 'direct',
      referredBy,
      cv,
    });
  } else {
    // Keep their details current; a new CV replaces the old one
    candidate.set({
      phone: input.phone ?? candidate.phone,
      profileUrl: input.profileUrl ?? candidate.profileUrl,
      ...(cv ? { cv } : {}),
    });
    await candidate.save();
  }
  const application = await Application.create({
    requisition: r._id,
    candidate: candidate._id,
    coverNote: input.coverNote ?? undefined,
    history: [{ stage: 'applied', at: new Date(), by: by ?? undefined }],
  });
  return { candidate, application };
};

/** HR or the hiring manager adds a candidate; anyone can refer one. */
export const addCandidate = async (
  req: Request,
  requisitionId: Id,
  input: CandidateInput,
  file?: Express.Multer.File,
) => {
  const r = await requisitionOr404(requisitionId);
  const running = canRun(req, r);
  if (r.status !== 'open') throw new AppError('This job isn’t taking applications');
  const referral = !running;
  const result = await applyTo(
    r,
    { ...input, source: referral ? 'referral' : (input.source ?? 'direct') },
    file,
    actor(req),
    referral ? req.staff!.id : null,
  );
  await recordAudit(req, {
    action: referral ? 'recruitment.referral' : 'recruitment.candidate_add',
    entity: {
      type: 'Application',
      id: result.application._id,
      label: `${input.name} → ${r.title}`,
    },
  });
  return result;
};

/** The public careers form. No account; the caller is rate limited. */
export const publicApply = async (
  slug: string,
  input: CandidateInput,
  file?: Express.Multer.File,
) => {
  const r = await Requisition.findOne({ slug, status: 'open', public: true });
  if (!r) throw new AppError('This job is no longer open', 404);
  const result = await applyTo(r, { ...input, source: 'careers' }, file, null, null);
  await recordAudit(null, {
    action: 'recruitment.apply',
    entity: { type: 'Application', id: result.application._id, label: r.title },
  });
  void sendEmail({
    to: result.candidate.email,
    subject: `We received your application: ${r.title}`,
    text: `Hello ${input.name.split(' ')[0]},\n\nThank you for applying for ${r.title} at ${COMPANY}. We'll be in touch about next steps.\n\n${COMPANY}`,
  });
  return result;
};

export const applicationOr404 = async (id: Id) => {
  const a = await Application.findById(id);
  if (!a) throw new AppError('Application not found', 404);
  const r = await requisitionOr404(a.requisition);
  return { a, r };
};

const moveTo = (
  a: ApplicationDoc,
  stage: Stage,
  by: { id: string; name: string } | null,
  note?: string | null,
) => {
  a.stage = stage;
  a.history.push({ stage, at: new Date(), by: by ?? undefined, note: note ?? undefined });
};

const TERMINAL: Stage[] = ['hired', 'rejected', 'withdrawn'];

export const moveStage = async (
  req: Request,
  id: Id,
  input: { stage: Stage; note?: string | null },
) => {
  const { a, r } = await applicationOr404(id);
  if (!canRun(req, r)) throw new AppError('Application not found', 404);
  if (input.stage === 'hired')
    throw new AppError('Hire someone from their accepted offer');
  if (a.stage === 'hired') throw new AppError('This person has been hired');
  if (a.stage === input.stage) return a;
  // Rejected or withdrawn people can be brought back to an open stage
  if (
    input.stage === 'offer' &&
    !(await Offer.exists({
      application: a._id,
      status: { $in: ['draft', 'sent', 'accepted'] },
    }))
  ) {
    throw new AppError('Make an offer to move them to this stage');
  }
  const from = a.stage;
  moveTo(a, input.stage, actor(req), input.note);
  if (input.stage === 'rejected') a.rejectionReason = input.note ?? undefined;
  await a.save();
  await recordAudit(req, {
    action: 'recruitment.stage',
    entity: { type: 'Application', id: a._id },
    before: { stage: from },
    after: { stage: input.stage },
  });
  // Withdraw a live offer when they're rejected or withdraw
  if (TERMINAL.includes(input.stage)) {
    await Offer.updateMany(
      { application: a._id, status: { $in: ['draft', 'sent'] } },
      { status: 'withdrawn' },
    );
  }
  return a;
};

export const addNote = async (req: Request, id: Id, text: string) => {
  const { a, r } = await applicationOr404(id);
  if (!canRun(req, r)) throw new AppError('Application not found', 404);
  a.notes.push({ text, by: actor(req), at: new Date() });
  await a.save();
  return a;
};

// ===================== interviews =====================

interface InterviewInput {
  title?: string | null;
  scheduledAt: Date;
  durationMinutes: number;
  mode: 'in_person' | 'video' | 'phone';
  location?: string | null;
  interviewers: string[];
}

const when = (d: Date) =>
  d.toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export const scheduleInterview = async (
  req: Request,
  applicationId: Id,
  input: InterviewInput,
) => {
  const { a, r } = await applicationOr404(applicationId);
  if (!canRun(req, r)) throw new AppError('Application not found', 404);
  if (TERMINAL.includes(a.stage as Stage))
    throw new AppError('This application is closed');
  if (input.scheduledAt.getTime() < Date.now() - 60 * 60 * 1000) {
    throw new AppError('Choose a time in the future');
  }
  const people = await Staff.find({
    _id: { $in: input.interviewers },
    status: { $ne: 'terminated' },
  })
    .select('name email')
    .lean();
  if (!people.length) throw new AppError('Add at least one interviewer');
  const candidate = await Candidate.findById(a.candidate).lean();
  const interview = await Interview.create({
    ...input,
    title: input.title || 'Interview',
    interviewers: people.map((p) => p._id),
    application: a._id,
    requisition: r._id,
    candidate: a.candidate,
    createdBy: actor(req),
  });
  if (['applied', 'screening'].includes(a.stage)) {
    moveTo(a, 'interview', actor(req));
    await a.save();
  }
  await recordAudit(req, {
    action: 'recruitment.interview_schedule',
    entity: {
      type: 'Interview',
      id: interview._id,
      label: `${candidate?.name} → ${r.title}`,
    },
    after: { scheduledAt: input.scheduledAt, interviewers: people.map((p) => p.name) },
  });
  const where = input.location ? ` (${input.location})` : '';
  for (const p of people) {
    void sendEmail({
      to: p.email,
      subject: `Interview: ${candidate?.name}, ${r.title}`,
      text: `Hello ${p.name.split(' ')[0]},\n\nYou're interviewing ${candidate?.name} for ${r.title} on ${when(input.scheduledAt)}${where}. Fill in your scorecard afterwards under Hiring → My interviews in StarTech Staff.\n\nStarTech Staff`,
    });
  }
  if (candidate) {
    void sendEmail({
      to: candidate.email,
      subject: `Interview invitation: ${r.title}`,
      text: `Hello ${candidate.name.split(' ')[0]},\n\nWe'd like to meet you for the ${r.title} role on ${when(input.scheduledAt)} (Lagos time), ${input.mode === 'video' ? 'by video' : input.mode === 'phone' ? 'by phone' : 'in person'}${where}. Reply to this email if the time doesn't work.\n\n${COMPANY}`,
    });
  }
  return interview;
};

export const interviewOr404 = async (id: Id) => {
  const i = await Interview.findById(id);
  if (!i) throw new AppError('Interview not found', 404);
  return i;
};

export const submitScorecard = async (
  req: Request,
  id: Id,
  input: {
    ratings: Array<{ criterion: string; rating: number }>;
    recommendation: 'strong_yes' | 'yes' | 'no' | 'strong_no';
    notes?: string | null;
  },
) => {
  const i = await interviewOr404(id);
  if (!i.interviewers.some((x) => String(x) === req.staff!.id)) {
    throw new AppError('You’re not on this interview', 403);
  }
  if (i.status === 'cancelled') throw new AppError('This interview was cancelled');
  if (i.scorecards.some((s) => String(s.interviewer) === req.staff!.id)) {
    throw new AppError('You’ve already sent your scorecard');
  }
  i.scorecards.push({
    ...input,
    notes: input.notes ?? undefined,
    interviewer: req.staff!.id,
    submittedAt: new Date(),
  });
  if (i.scorecards.length >= i.interviewers.length) i.status = 'completed';
  await i.save();
  await recordAudit(req, {
    action: 'recruitment.scorecard',
    entity: { type: 'Interview', id: i._id },
    after: { recommendation: input.recommendation },
  });
  return i;
};

export const cancelInterview = async (req: Request, id: Id) => {
  const i = await interviewOr404(id);
  const r = await requisitionOr404(i.requisition);
  if (!canRun(req, r)) throw new AppError('Interview not found', 404);
  if (i.status !== 'scheduled') throw new AppError('This interview isn’t scheduled');
  i.status = 'cancelled';
  await i.save();
  await recordAudit(req, {
    action: 'recruitment.interview_cancel',
    entity: { type: 'Interview', id: i._id },
  });
  return i;
};

/**
 * Scorecards are independent: an interviewer sees the others' only after
 * sending their own. HR and the hiring manager see all.
 */
export const presentInterview = (
  req: Request,
  i: InstanceType<typeof Interview> | Record<string, unknown>,
  seesAll: boolean,
) => {
  const o = (
    'toObject' in i && typeof i.toObject === 'function' ? i.toObject() : i
  ) as Record<string, unknown> & {
    scorecards: Array<{ interviewer: unknown }>;
  };
  const mineSent = o.scorecards.some((s) => String(s.interviewer) === req.staff!.id);
  return {
    ...o,
    scorecards:
      seesAll || mineSent
        ? o.scorecards
        : o.scorecards.filter((s) => String(s.interviewer) === req.staff!.id),
    hiddenScorecards: seesAll || mineSent ? 0 : o.scorecards.length,
  };
};

// ===================== offers =====================

export interface OfferInput {
  jobTitle: string;
  department: string;
  grade?: string | null;
  employmentType: string;
  salary: number;
  startDate: Date;
  probationMonths: number;
  manager?: string | null;
  location?: string | null;
  expiresAt?: Date | null;
  terms?: string | null;
}

export const offerOr404 = async (id: Id) => {
  const o = await Offer.findById(id);
  if (!o) throw new AppError('Offer not found', 404);
  return o;
};

const recruiterOnly = (req: Request) => {
  if (!isRecruiter(req)) throw new AppError('Only HR handles offers', 403);
};

const checkOffer = async (input: OfferInput) => {
  if (!(await Department.exists({ _id: input.department })))
    throw new AppError('Department not found');
  if (input.manager) await assertValidManager(null, input.manager);
  if (input.expiresAt && input.expiresAt > input.startDate) {
    throw new AppError('The reply deadline should be before the start date');
  }
};

export const createOffer = async (req: Request, applicationId: Id, input: OfferInput) => {
  recruiterOnly(req);
  const { a, r } = await applicationOr404(applicationId);
  if (TERMINAL.includes(a.stage as Stage))
    throw new AppError('This application is closed');
  if (
    await Offer.exists({
      application: a._id,
      status: { $in: ['draft', 'sent', 'accepted'] },
    })
  ) {
    throw new AppError('There is already a live offer for this person');
  }
  await checkOffer(input);
  const offer = await Offer.create({
    ...input,
    application: a._id,
    requisition: r._id,
    candidate: a.candidate,
    createdBy: actor(req),
  });
  if (a.stage !== 'offer') {
    moveTo(a, 'offer', actor(req));
    await a.save();
  }
  await recordAudit(req, {
    action: 'recruitment.offer_create',
    entity: { type: 'Offer', id: offer._id, label: r.title },
    after: { salary: input.salary, startDate: input.startDate, jobTitle: input.jobTitle },
  });
  return offer;
};

export const updateOffer = async (req: Request, id: Id, input: OfferInput) => {
  recruiterOnly(req);
  const offer = await offerOr404(id);
  if (offer.status !== 'draft') throw new AppError('Only a draft offer can be changed');
  await checkOffer(input);
  const before = {
    salary: offer.salary,
    startDate: offer.startDate,
    jobTitle: offer.jobTitle,
  };
  offer.set(input);
  await offer.save();
  await recordAudit(req, {
    action: 'recruitment.offer_update',
    entity: { type: 'Offer', id: offer._id },
    before,
    after: { salary: offer.salary, startDate: offer.startDate, jobTitle: offer.jobTitle },
  });
  return offer;
};

export const letterFor = async (offer: InstanceType<typeof Offer>, signedBy: string) => {
  const [candidate, dept, manager] = await Promise.all([
    Candidate.findById(offer.candidate).lean(),
    Department.findById(offer.department).select('name').lean(),
    offer.manager ? Staff.findById(offer.manager).select('name').lean() : null,
  ]);
  const pdf = await offerLetterPdf({
    company: COMPANY,
    date: offer.sentAt ?? new Date(),
    candidate: candidate?.name ?? 'Candidate',
    jobTitle: offer.jobTitle,
    department: dept?.name ?? '',
    employmentType: offer.employmentType ?? 'full_time',
    salary: offer.salary,
    startDate: offer.startDate,
    probationMonths: offer.probationMonths ?? 0,
    manager: manager?.name,
    location: offer.location,
    expiresAt: offer.expiresAt,
    terms: offer.terms,
    signedBy,
  });
  const filename = `Offer - ${candidate?.name ?? 'candidate'}.pdf`.replace(
    /[^\w .-]/g,
    '',
  );
  return { pdf, filename, candidate };
};

export const sendOffer = async (req: Request, id: Id) => {
  recruiterOnly(req);
  const offer = await offerOr404(id);
  if (offer.status !== 'draft') throw new AppError('This offer has been sent');
  offer.set({ status: 'sent', sentAt: new Date() });
  await offer.save();
  const { pdf, filename, candidate } = await letterFor(offer, req.staff!.name);
  await recordAudit(req, {
    action: 'recruitment.offer_send',
    entity: { type: 'Offer', id: offer._id, label: candidate?.name },
  });
  if (candidate) {
    void sendEmail({
      to: candidate.email,
      subject: `Your offer from ${COMPANY}`,
      text: `Hello ${candidate.name.split(' ')[0]},\n\nWe're delighted to offer you the role of ${offer.jobTitle}. Your offer letter is attached. Please reply to let us know your decision.\n\n${req.staff!.name}\n${COMPANY}`,
      attachments: [{ filename, content: pdf }],
    });
  }
  return offer;
};

/** HR records the candidate's answer. */
export const respondToOffer = async (
  req: Request,
  id: Id,
  response: 'accepted' | 'declined' | 'withdrawn',
  note?: string | null,
) => {
  recruiterOnly(req);
  const offer = await offerOr404(id);
  const allowed = response === 'withdrawn' ? ['draft', 'sent'] : ['sent'];
  if (!allowed.includes(offer.status)) throw new AppError('Not possible for this offer');
  const from = offer.status;
  offer.set({
    status: response,
    respondedAt: new Date(),
    responseNote: note ?? undefined,
  });
  await offer.save();
  if (response === 'declined') {
    const a = await Application.findById(offer.application);
    if (a && !TERMINAL.includes(a.stage as Stage)) {
      moveTo(a, 'withdrawn', actor(req), 'Declined the offer');
      await a.save();
    }
  }
  await recordAudit(req, {
    action: `recruitment.offer_${response === 'accepted' ? 'accept' : response === 'declined' ? 'decline' : 'withdraw'}`,
    entity: { type: 'Offer', id: offer._id },
    before: { status: from },
    after: { status: response, note: note ?? null },
  });
  return offer;
};

// ===================== hire =====================

/**
 * Turn an accepted offer into an employee: staff record (through the
 * normal hire path), employment history, department membership, an
 * onboarding checklist, and an emailed invitation to set a password.
 * Idempotent: an offer hires once.
 */
export const hireFromOffer = async (
  req: Request,
  id: Id,
  input: { buddy?: string | null; template?: string | null },
) => {
  recruiterOnly(req);
  const result = await withTransaction(async (session) => {
    const offer = await Offer.findById(id).session(session);
    if (!offer) throw new AppError('Offer not found', 404);
    if (offer.hiredStaff)
      throw new AppError('This offer has already been used to hire someone');
    if (offer.status !== 'accepted')
      throw new AppError('Record that the offer was accepted first');
    const candidate = await Candidate.findById(offer.candidate).session(session);
    if (!candidate) throw new AppError('Candidate not found', 404);
    if (await Staff.exists({ email: candidate.email }).session(session)) {
      throw new AppError('A staff account with this email already exists');
    }
    if (input.buddy && !(await Staff.exists({ _id: input.buddy }).session(session))) {
      throw new AppError('Buddy not found');
    }
    const startDate = workDateOf(offer.startDate);
    const probationEndDate = offer.probationMonths
      ? addMonths(startDate, offer.probationMonths)
      : null;
    const [staff] = await Staff.create(
      [
        {
          name: candidate.name,
          email: candidate.email,
          phone: candidate.phone,
          // Never used: they set their own through the invitation link
          password: `${crypto.randomBytes(18).toString('base64url')}aA1!`,
          role: 'staff',
          department: offer.department,
          jobTitle: offer.jobTitle,
          grade: offer.grade,
          employmentType: offer.employmentType,
          salary: offer.salary,
          startDate,
          probationEndDate,
          employmentStage: initialStage(probationEndDate),
          manager: offer.manager ?? null,
          workLocation: offer.location,
        },
      ],
      { session: session ?? undefined },
    );
    await setStaffDepartment(staff._id, offer.department, session);
    await recordHire(req, staff, session);
    await recordAudit(
      req,
      {
        action: 'staff.create',
        entity: { type: 'Staff', id: staff._id, label: staff.name },
        after: {
          email: staff.email,
          jobTitle: staff.jobTitle,
          department: offer.department,
          salary: staff.salary,
          startDate,
          via: 'offer',
        },
      },
      { session },
    );

    offer.hiredStaff = staff._id;
    await offer.save({ session });
    candidate.staff = staff._id;
    await candidate.save({ session });
    const a = await Application.findById(offer.application).session(session);
    if (a) {
      moveTo(a, 'hired', actor(req));
      await a.save({ session });
    }
    const r = await Requisition.findById(offer.requisition).session(session);
    if (r) {
      r.hired = (r.hired ?? 0) + 1;
      if (r.hired >= r.headcount && ['open', 'on_hold', 'approved'].includes(r.status)) {
        r.status = 'filled';
        r.closedAt = new Date();
      }
      await r.save({ session });
    }
    const checklist = await createChecklist(
      req,
      {
        kind: 'onboarding',
        staff: staff._id,
        date: startDate,
        buddy: input.buddy ?? null,
        template: input.template ?? null,
        offer: offer._id,
      },
      session,
    );
    await recordAudit(
      req,
      {
        action: 'recruitment.hire',
        entity: { type: 'Offer', id: offer._id, label: staff.name },
        after: { staff: staff._id, requisitionFilled: r?.status === 'filled' },
      },
      { session },
    );
    return { staff, checklist };
  });

  // After commit: invitation to set a password (a week to use it)
  const link = await issuePasswordLink(result.staff._id, INVITE_DAYS * 24 * 60);
  void sendEmail({
    to: result.staff.email,
    subject: `Welcome to ${COMPANY}`,
    text: `Hello ${result.staff.name.split(' ')[0]},\n\nWelcome aboard. Set your password for StarTech Staff with this link (it works for ${INVITE_DAYS} days):\n${link}\n\nYour sign-in is ${result.staff.email}. Your first-week checklist is waiting for you after you sign in.\n\n${COMPANY}`,
  });
  return result;
};

/** A fresh invitation link, e.g. when the first one expired. */
export const resendInvite = async (req: Request, staffId: Id) => {
  recruiterOnly(req);
  const staff = await Staff.findById(staffId).select('name email status').lean();
  if (!staff || staff.status === 'terminated')
    throw new AppError('Staff member not found', 404);
  const link = await issuePasswordLink(staff._id, INVITE_DAYS * 24 * 60);
  await sendEmail({
    to: staff.email,
    subject: `Set your StarTech Staff password`,
    text: `Hello ${staff.name.split(' ')[0]},\n\nUse this link to set your password (it works for ${INVITE_DAYS} days):\n${link}\n\n${COMPANY}`,
  });
  await recordAudit(req, {
    action: 'staff.invite',
    entity: { type: 'Staff', id: staff._id, label: staff.name },
  });
};

export { OPEN_STAGES };
