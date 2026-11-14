import type { Request, RequestHandler, Response } from 'express';
import Application, { STAGES } from '../models/Application.js';
import Candidate from '../models/Candidate.js';
import Checklist, { ChecklistTemplate } from '../models/Checklist.js';
import Interview from '../models/Interview.js';
import Offer from '../models/Offer.js';
import Requisition from '../models/Requisition.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { signedDownloadUrl } from '../lib/storage.js';
import { recordAudit } from '../services/auditService.js';
import { getSettings } from '../services/settingsService.js';
import {
  canSee,
  cancelChecklist,
  checklistOr404,
  createChecklist,
  isHrUser,
  listTemplates,
  presentChecklist,
  saveExitInterview,
  tickItem,
} from '../services/checklistService.js';
import * as rec from '../services/recruitmentService.js';

/** Recruitment, onboarding and offboarding [3.6]. */
const id = (req: Request) => String(req.params.id);
const ok = (res: Response, body: object = {}, status = 200) =>
  res.status(status).json({ success: true, ...body });
const handle =
  (
    label: string,
    fn: (req: Request, res: Response) => Promise<unknown>,
  ): RequestHandler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      respondWithError(res, error, label);
    }
  };

const stageCounts = async (ids: unknown[]) => {
  const rows = await Application.aggregate<{ _id: { r: unknown; s: string }; n: number }>(
    [
      { $match: { requisition: { $in: ids } } },
      { $group: { _id: { r: '$requisition', s: '$stage' }, n: { $sum: 1 } } },
    ],
  );
  const out = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const k = String(row._id.r);
    out.set(k, { ...(out.get(k) ?? {}), [row._id.s]: row.n });
  }
  return out;
};

// ===================== requisitions =====================

export const listRequisitions = handle('List jobs', async (req, res) => {
  const all = rec.isRecruiter(req) || rec.isApprover(req);
  const me = req.staff!.id;
  const filter = all ? {} : { $or: [{ hiringManager: me }, { 'requestedBy.id': me }] };
  const list = await Requisition.find(filter)
    .sort({ updatedAt: -1 })
    .populate('department', 'name')
    .populate('hiringManager', 'name')
    .lean();
  const counts = await stageCounts(list.map((r) => r._id));
  ok(res, {
    requisitions: list.map((r) => ({ ...r, stages: counts.get(String(r._id)) ?? {} })),
    canApprove: rec.isApprover(req),
    canManage: rec.isRecruiter(req),
  });
});

export const createRequisition = handle('Create job', async (req, res) => {
  ok(res, { requisition: await rec.createRequisition(req, req.body) }, 201);
});

export const getRequisition = handle('Get job', async (req, res) => {
  const r = await rec.requisitionOr404(id(req));
  if (!rec.canFollow(req, r)) throw new AppError('Job not found', 404);
  await r.populate([
    { path: 'department', select: 'name' },
    { path: 'hiringManager', select: 'name' },
  ]);
  const applications = await Application.find({ requisition: r._id })
    .select('candidate stage updatedAt createdAt rejectionReason')
    .populate('candidate', 'name email source referredBy')
    .sort({ updatedAt: -1 })
    .lean();
  ok(res, {
    requisition: r,
    applications,
    stages: STAGES,
    canManage: rec.isRecruiter(req),
    canRun: rec.isRecruiter(req) || rec.isOwner(req, r),
    canApprove:
      rec.isApprover(req) &&
      r.status === 'pending' &&
      String(r.requestedBy?.id) !== req.staff!.id,
  });
});

export const updateRequisition = handle('Update job', async (req, res) => {
  ok(res, { requisition: await rec.updateRequisition(req, id(req), req.body) });
});
export const submitRequisition = handle('Send job for approval', async (req, res) => {
  ok(res, { requisition: await rec.submitRequisition(req, id(req)) });
});
export const decideRequisition = handle('Decide job', async (req, res) => {
  ok(res, {
    requisition: await rec.decideRequisition(
      req,
      id(req),
      req.body.decision,
      req.body.note,
    ),
  });
});
export const publishRequisition = handle('Post job', async (req, res) => {
  ok(res, { requisition: await rec.publishRequisition(req, id(req), req.body.public) });
});
export const requisitionStatus = handle('Change job status', async (req, res) => {
  ok(res, { requisition: await rec.setRequisitionStatus(req, id(req), req.body.status) });
});

export const addCandidate = handle('Add candidate', async (req, res) => {
  const { application } = await rec.addCandidate(req, id(req), req.body, req.file);
  ok(res, { application }, 201);
});

/** Open jobs, for referrals and internal moves (everyone signed in). */
export const openJobs = handle('Open jobs', async (_req, res) => {
  const jobs = await Requisition.find({ status: 'open' })
    .select(
      'title department employmentType location description requirements postedAt public slug',
    )
    .populate('department', 'name')
    .sort({ postedAt: -1 })
    .lean();
  ok(res, { jobs });
});

// ===================== applications =====================

/** HR, the hiring manager, or someone interviewing them. */
const applicationAccess = async (req: Request, appId: string) => {
  const { a, r } = await rec.applicationOr404(appId);
  const follows = rec.canFollow(req, r);
  const interviewer = await Interview.exists({
    application: a._id,
    interviewers: req.staff!.id,
  });
  if (!follows && !interviewer) throw new AppError('Application not found', 404);
  return { a, r, follows, runs: rec.isRecruiter(req) || rec.isOwner(req, r) };
};

export const getApplication = handle('Get application', async (req, res) => {
  const { a, r, follows, runs } = await applicationAccess(req, id(req));
  const [candidate, interviews, offers, others] = await Promise.all([
    Candidate.findById(a.candidate).populate('referredBy', 'name').lean(),
    Interview.find({ application: a._id })
      .sort({ scheduledAt: 1 })
      .populate('interviewers', 'name')
      .populate('scorecards.interviewer', 'name')
      .lean(),
    follows
      ? Offer.find({ application: a._id })
          .sort({ createdAt: -1 })
          .populate('manager', 'name')
          .lean()
      : [],
    // Their other applications
    follows
      ? Application.find({ candidate: a.candidate, _id: { $ne: a._id } })
          .select('requisition stage')
          .populate('requisition', 'title')
          .lean()
      : [],
  ]);
  await r.populate('department', 'name');
  ok(res, {
    application: follows ? a : { _id: a._id, stage: a.stage },
    requisition: r,
    candidate: candidate && {
      ...candidate,
      cv: candidate.cv
        ? { originalName: candidate.cv.originalName, bytes: candidate.cv.bytes }
        : null,
    },
    // Interviewers are populated: keep the id (for the visibility rule) and name
    interviews: interviews.map((i) =>
      rec.presentInterview(
        req,
        {
          ...i,
          scorecards: i.scorecards.map((s) => {
            const who = s.interviewer as unknown as { _id?: unknown; name?: string };
            return {
              ...s,
              interviewer: who?._id ?? s.interviewer,
              interviewerName: who?.name,
            };
          }),
        },
        follows,
      ),
    ),
    offers,
    otherApplications: others,
    canRun: runs,
    canManage: rec.isRecruiter(req),
  });
});

export const getCv = handle('Download CV', async (req, res) => {
  const { a } = await applicationAccess(req, id(req));
  const candidate = await Candidate.findById(a.candidate).lean();
  if (!candidate?.cv) throw new AppError('No CV on file', 404);
  await recordAudit(req, {
    action: 'recruitment.cv_view',
    entity: { type: 'Candidate', id: candidate._id, label: candidate.name },
  });
  ok(res, { url: signedDownloadUrl(candidate.cv) });
});

export const moveStage = handle('Move stage', async (req, res) => {
  ok(res, { application: await rec.moveStage(req, id(req), req.body) });
});
export const addNote = handle('Add note', async (req, res) => {
  ok(res, { application: await rec.addNote(req, id(req), req.body.text) });
});

// ===================== interviews =====================

export const scheduleInterview = handle('Schedule interview', async (req, res) => {
  ok(res, { interview: await rec.scheduleInterview(req, id(req), req.body) }, 201);
});

export const myInterviews = handle('My interviews', async (req, res) => {
  const list = await Interview.find({
    interviewers: req.staff!.id,
    status: { $ne: 'cancelled' },
  })
    .sort({ scheduledAt: -1 })
    .limit(100)
    .populate('candidate', 'name')
    .populate('requisition', 'title')
    .lean();
  ok(res, {
    interviews: list.map((i) => ({
      _id: i._id,
      application: i.application,
      title: i.title,
      scheduledAt: i.scheduledAt,
      durationMinutes: i.durationMinutes,
      mode: i.mode,
      location: i.location,
      status: i.status,
      candidate: i.candidate,
      requisition: i.requisition,
      scorecardSent: i.scorecards.some((s) => String(s.interviewer) === req.staff!.id),
    })),
  });
});

export const submitScorecard = handle('Send scorecard', async (req, res) => {
  await rec.submitScorecard(req, id(req), req.body);
  ok(res);
});
export const cancelInterview = handle('Cancel interview', async (req, res) => {
  ok(res, { interview: await rec.cancelInterview(req, id(req)) });
});

// ===================== offers =====================

export const createOffer = handle('Create offer', async (req, res) => {
  ok(res, { offer: await rec.createOffer(req, id(req), req.body) }, 201);
});
export const updateOffer = handle('Update offer', async (req, res) => {
  ok(res, { offer: await rec.updateOffer(req, id(req), req.body) });
});
export const sendOffer = handle('Send offer', async (req, res) => {
  ok(res, { offer: await rec.sendOffer(req, id(req)), message: 'Offer sent' });
});
export const respondOffer = handle('Record offer response', async (req, res) => {
  ok(res, {
    offer: await rec.respondToOffer(req, id(req), req.body.response, req.body.note),
  });
});
export const offerLetter = handle('Offer letter', async (req, res) => {
  if (!rec.isRecruiter(req)) throw new AppError('Offer not found', 404);
  const offer = await rec.offerOr404(id(req));
  const signer = offer.createdBy?.name ?? req.staff!.name;
  const { pdf, filename } = await rec.letterFor(offer, signer);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(pdf);
});
export const hire = handle('Hire', async (req, res) => {
  const { staff, checklist } = await rec.hireFromOffer(req, id(req), req.body);
  ok(
    res,
    {
      staff: { _id: staff._id, name: staff.name, email: staff.email },
      checklist: checklist._id,
    },
    201,
  );
});
export const resendInvite = handle('Resend invitation', async (req, res) => {
  await rec.resendInvite(req, id(req));
  ok(res, { message: 'Invitation sent' });
});

// ===================== checklists =====================

const canSeeAllChecklists = (req: Request) =>
  isHrUser(req) || hasPermission(req.staff!.adminRole, 'payroll:manage');

export const listChecklists = handle('List checklists', async (req, res) => {
  if (!canSeeAllChecklists(req)) throw new AppError('Not allowed', 403);
  const { kind, status } = req.query;
  const list = await Checklist.find({
    ...(kind === 'onboarding' || kind === 'offboarding' ? { kind } : {}),
    status:
      status === 'all'
        ? { $exists: true }
        : typeof status === 'string' && status
          ? status
          : 'open',
  })
    .select('-exitInterview')
    .sort({ date: 1 })
    .populate('staff', 'name jobTitle')
    .populate('buddy', 'name')
    .lean();
  ok(res, {
    checklists: list.map((c) => ({
      ...c,
      items: undefined,
      total: c.items.length,
      done: c.items.filter((i) => i.done).length,
      overdue: c.items.filter((i) => !i.done && i.dueDate && i.dueDate < new Date())
        .length,
    })),
  });
});

/** Checklists I'm on: my own, people I manage, people I buddy. */
export const myChecklists = handle('My checklists', async (req, res) => {
  const me = req.staff!.id;
  const list = await Checklist.find({
    status: 'open',
    $or: [{ staff: me }, { manager: me }, { buddy: me }],
  })
    .sort({ date: 1 })
    .populate('staff', 'name jobTitle');
  ok(res, { checklists: list.map((c) => presentChecklist(req, c)) });
});

export const getChecklist = handle('Get checklist', async (req, res) => {
  const list = await checklistOr404(id(req));
  if (!canSee(req, list)) throw new AppError('Checklist not found', 404);
  await list.populate([
    { path: 'staff', select: 'name jobTitle email' },
    { path: 'manager', select: 'name' },
    { path: 'buddy', select: 'name' },
  ]);
  ok(res, { checklist: presentChecklist(req, list), canManage: isHrUser(req) });
});

export const startChecklist = handle('Start checklist', async (req, res) => {
  ok(res, { checklist: await createChecklist(req, req.body) }, 201);
});
export const tick = handle('Tick item', async (req, res) => {
  const list = await tickItem(req, id(req), String(req.params.itemId), req.body);
  ok(res, { checklist: presentChecklist(req, list) });
});
export const exitInterview = handle('Exit interview', async (req, res) => {
  const list = await saveExitInterview(req, id(req), req.body);
  ok(res, { checklist: presentChecklist(req, list) });
});
export const cancel = handle('Cancel checklist', async (req, res) => {
  await cancelChecklist(req, id(req), req.body.note);
  ok(res);
});

export const getChecklistTemplates = handle('Checklist templates', async (_req, res) => {
  ok(res, { templates: await listTemplates() });
});
export const updateChecklistTemplate = handle(
  'Update checklist template',
  async (req, res) => {
    const t = await ChecklistTemplate.findById(id(req));
    if (!t) throw new AppError('Template not found', 404);
    const before = { items: t.items.map((i) => i.title) };
    t.set(req.body);
    await t.save();
    await recordAudit(req, {
      action: 'checklist.template_update',
      entity: { type: 'ChecklistTemplate', id: t._id, label: t.name },
      before,
      after: { items: t.items.map((i) => i.title) },
    });
    ok(res, { template: t });
  },
);

// ===================== public careers page =====================

const publicJob = {
  select:
    'title department employmentType location description requirements postedAt slug',
};

export const careers = handle('Careers', async (_req, res) => {
  const jobs = await Requisition.find({ status: 'open', public: true })
    .select(publicJob.select)
    .populate('department', 'name')
    .sort({ postedAt: -1 })
    .lean();
  ok(res, { company: rec.COMPANY, jobs: jobs.map(({ _id, ...j }) => j) });
});

export const careerJob = handle('Careers job', async (req, res) => {
  const job = await Requisition.findOne({
    slug: String(req.params.slug),
    status: 'open',
    public: true,
  })
    .select(publicJob.select)
    .populate('department', 'name')
    .lean();
  if (!job) throw new AppError('This job is no longer open', 404);
  const { _id, ...rest } = job;
  // Shown in the privacy note on the form [Phase 4]
  const { candidateMonths } = (await getSettings()).retention;
  ok(res, { company: rec.COMPANY, job: rest, retentionMonths: candidateMonths });
});

export const careerApply = handle('Apply', async (req, res) => {
  // Honeypot filled: pretend it worked, store nothing
  if (req.body.website) return ok(res, { message: 'Application received' }, 201);
  const { website: _w, ...input } = req.body;
  await rec.publicApply(String(req.params.slug), input, req.file);
  ok(res, { message: 'Application received' }, 201);
});
