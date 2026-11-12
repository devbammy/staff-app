import type { Request } from 'express';
import mongoose from 'mongoose';
import Appraisal from '../models/Appraisal.js';
import Attendance from '../models/Attendance.js';
import Goal from '../models/Goal.js';
import Pip from '../models/Pip.js';
import ReviewCycle from '../models/ReviewCycle.js';
import ReviewTemplate from '../models/ReviewTemplate.js';
import Staff from '../models/Staff.js';
import Task from '../models/Task.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { sendEmail } from '../lib/email.js';
import { addDays, workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { lineManagerOf } from './leaveRequestService.js';
import type { Id } from '../types/common.js';

/**
 * Performance management [3.5]: templates, review cycles, appraisals
 * (self → manager → calibration → done), goals and OKRs, 360 feedback and
 * PIPs. Task and attendance figures for the period are shown as evidence.
 */
const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });
export const isHr = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'reviews:manage');

// ---------- templates ----------

export const DEFAULT_TEMPLATE = {
  name: 'Standard review',
  competencies: [
    {
      key: 'quality',
      name: 'Quality of work',
      description: 'Accurate, thorough work that meets the standard.',
    },
    {
      key: 'delivery',
      name: 'Delivery',
      description: 'Gets things done on time and keeps commitments.',
    },
    {
      key: 'collaboration',
      name: 'Collaboration',
      description: 'Works well with others and shares knowledge.',
    },
    {
      key: 'communication',
      name: 'Communication',
      description: 'Clear, timely and respectful communication.',
    },
    {
      key: 'ownership',
      name: 'Initiative and ownership',
      description: 'Takes responsibility and improves things unprompted.',
    },
    {
      key: 'reliability',
      name: 'Attendance and reliability',
      description: 'Punctual and dependable.',
    },
  ],
  selfReview: true,
  includeGoals: true,
  peerFeedback: false,
};

export const listTemplates = async () => {
  if (!(await ReviewTemplate.exists({}))) await ReviewTemplate.create(DEFAULT_TEMPLATE);
  return ReviewTemplate.find({ active: true }).sort({ createdAt: 1 }).lean();
};

/** 'Quality of work' → 'quality_of_work' */
export const keyFor = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'competency';

// ---------- evidence ----------

/** Task and attendance figures for a person over a period. */
export const inputsFor = async (staffId: Id, start: Date, end: Date) => {
  const endOfDay = addDays(end, 1);
  const [tasks, attendance] = await Promise.all([
    Task.find({
      assignedTo: staffId,
      $or: [
        { dueDate: { $gte: start, $lt: endOfDay } },
        { dueDate: null, createdAt: { $gte: start, $lt: endOfDay } },
      ],
    })
      .select('status dueDate updatedAt')
      .lean(),
    Attendance.aggregate<{ _id: string; n: number }>([
      {
        $match: {
          staff: new mongoose.Types.ObjectId(String(staffId)),
          date: { $gte: start, $lt: endOfDay },
        },
      },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
  ]);
  const completed = tasks.filter((t) => t.status === 'completed');
  // Tasks have no completion date: the last update of a completed task
  // stands in for it
  const onTime = completed.filter(
    (t) => !t.dueDate || t.updatedAt <= addDays(t.dueDate, 1),
  ).length;
  const now = new Date();
  const att = Object.fromEntries(attendance.map((a) => [a._id, a.n]));
  const worked = (att.present ?? 0) + (att.late ?? 0);
  return {
    tasks: {
      total: tasks.length,
      completed: completed.length,
      onTimeRate: completed.length ? Math.round((onTime / completed.length) * 100) : null,
      overdue: tasks.filter(
        (t) => t.status !== 'completed' && t.dueDate && t.dueDate < now,
      ).length,
    },
    attendance: {
      present: att.present ?? 0,
      late: att.late ?? 0,
      absent: att.absent ?? 0,
      leave: att.leave ?? 0,
      punctualityRate: worked ? Math.round(((att.present ?? 0) / worked) * 100) : null,
    },
  };
};

// ---------- cycles ----------

export const launchCycle = async (req: Request, cycleId: Id) => {
  const cycle = await ReviewCycle.findById(cycleId);
  if (!cycle) throw new AppError('Review cycle not found', 404);
  if (cycle.status !== 'draft')
    throw new AppError('This cycle has already been launched');
  const template = await ReviewTemplate.findById(cycle.template).lean();
  if (!template) throw new AppError('Choose a template');
  const people = await Staff.find({
    role: { $ne: 'admin' },
    status: { $ne: 'terminated' },
    ...(cycle.departments.length ? { department: { $in: cycle.departments } } : {}),
  })
    .select('name email')
    .lean();
  if (!people.length) throw new AppError('No one is in this cycle');

  const created = await withTransaction(async (session) => {
    const docs = [];
    for (const p of people) {
      docs.push({
        cycle: cycle._id,
        staff: p._id,
        manager: await lineManagerOf(p._id),
        stage: template.selfReview ? 'self' : 'manager',
      });
    }
    await Appraisal.insertMany(docs, { session: session ?? undefined });
    cycle.set({
      status: 'open',
      launchedAt: new Date(),
      templateSnapshot: {
        name: template.name,
        competencies: template.competencies,
        selfReview: template.selfReview,
        includeGoals: template.includeGoals,
        peerFeedback: template.peerFeedback,
      },
    });
    await cycle.save({ session });
    await recordAudit(
      req,
      {
        action: 'performance.cycle_launch',
        entity: { type: 'ReviewCycle', id: cycle._id, label: cycle.name },
        after: { people: docs.length },
      },
      { session },
    );
    return docs.length;
  });

  // Let people know (best effort)
  for (const p of people) {
    void sendEmail({
      to: p.email,
      subject: `${cycle.name}: your review has started`,
      text: `Hello ${p.name.split(' ')[0]},\n\n${cycle.name} has started.${template.selfReview ? ' Please complete your self-review' + (cycle.selfDue ? ` by ${cycle.selfDue.toISOString().slice(0, 10)}` : '') + ' under Performance in StarTech Staff.' : ''}\n\nStarTech HR`,
    });
  }
  return created;
};

/** HR moves an open cycle to calibration, or closes it. */
export const advanceCycle = async (
  req: Request,
  cycleId: Id,
  to: 'calibration' | 'closed',
) =>
  withTransaction(async (session) => {
    const cycle = await ReviewCycle.findById(cycleId).session(session);
    if (!cycle) throw new AppError('Review cycle not found', 404);
    const from = cycle.status;
    if (to === 'calibration' && from !== 'open')
      throw new AppError('Only an open cycle can move to calibration');
    if (to === 'closed' && !['open', 'calibration'].includes(from)) {
      throw new AppError('This cycle isn’t open');
    }
    if (to === 'closed') {
      const waiting = await Appraisal.countDocuments({
        cycle: cycle._id,
        stage: { $in: ['self', 'manager'] },
      }).session(session);
      if (waiting) {
        throw new AppError(
          `${waiting} review${waiting === 1 ? ' is' : 's are'} still waiting for a self or manager review`,
        );
      }
      // Any not calibrated by hand take the manager's overall rating
      const open = await Appraisal.find({
        cycle: cycle._id,
        stage: 'calibration',
      }).session(session);
      for (const a of open) {
        a.stage = 'done';
        // Untouched reviews: HR (closing) accepts the manager's rating
        if (a.calibration?.finalRating == null) {
          a.set('calibration', {
            finalRating: a.managerReview?.overall,
            by: actor(req),
            at: new Date(),
          });
        }
        await a.save({ session });
      }
      cycle.closedAt = new Date();
    }
    cycle.status = to;
    await cycle.save({ session });
    await recordAudit(
      req,
      {
        action: `performance.cycle_${to === 'closed' ? 'close' : 'calibrate'}`,
        entity: { type: 'ReviewCycle', id: cycle._id, label: cycle.name },
        before: { status: from },
        after: { status: to },
      },
      { session },
    );
    return cycle;
  });

// ---------- appraisals ----------

type AppraisalDoc = InstanceType<typeof Appraisal>;

export const appraisalOr404 = async (id: Id) => {
  const a = await Appraisal.findById(id);
  if (!a) throw new AppError('Review not found', 404);
  return a;
};

/** Who's looking: the person, their manager in this review, a peer, or HR. */
export const roleIn = (req: Request, a: AppraisalDoc) => {
  if (String(a.staff) === req.staff!.id) return 'self' as const;
  if (a.manager && String(a.manager) === req.staff!.id) return 'manager' as const;
  if (isHr(req)) return 'hr' as const;
  if (a.peers.some((p) => String(p.reviewer) === req.staff!.id)) return 'peer' as const;
  return null;
};

const competencyKeys = async (a: AppraisalDoc) => {
  const cycle = await ReviewCycle.findById(a.cycle)
    .select('templateSnapshot status')
    .lean();
  if (!cycle) throw new AppError('Review cycle not found', 404);
  if (!['open', 'calibration'].includes(cycle.status))
    throw new AppError('This review cycle isn’t open');
  const keys = (
    (cycle.templateSnapshot as { competencies?: Array<{ key: string }> })?.competencies ??
    []
  ).map((c) => c.key);
  return { cycle, keys };
};

const checkRatings = (ratings: Array<{ key: string }>, keys: string[]) => {
  const given = new Set(ratings.map((r) => r.key));
  const missing = keys.filter((k) => !given.has(k));
  if (missing.length) throw new AppError('Rate every competency before submitting');
  if (ratings.some((r) => !keys.includes(r.key)))
    throw new AppError('Unknown competency');
};

interface ReviewInput {
  ratings: Array<{ key: string; rating: number; comment?: string | null }>;
  summary?: string | null;
  overall?: number;
  submit: boolean;
}

export const saveSelf = async (req: Request, id: Id, input: ReviewInput) => {
  const a = await appraisalOr404(id);
  if (roleIn(req, a) !== 'self') throw new AppError('This isn’t your review', 403);
  if (a.stage !== 'self') throw new AppError('Your self-review has been sent');
  const { keys } = await competencyKeys(a);
  if (input.submit) checkRatings(input.ratings, keys);
  a.set('self', {
    ratings: input.ratings,
    summary: input.summary ?? undefined,
    submittedAt: input.submit ? new Date() : undefined,
  });
  if (input.submit) a.stage = 'manager';
  await a.save();
  if (input.submit) {
    await recordAudit(req, {
      action: 'performance.self_submit',
      entity: { type: 'Appraisal', id: a._id },
    });
  }
  return a;
};

export const saveManager = async (req: Request, id: Id, input: ReviewInput) => {
  const a = await appraisalOr404(id);
  const role = roleIn(req, a);
  if (role !== 'manager' && role !== 'hr')
    throw new AppError('Only their manager or HR can write this review', 403);
  // A manager can write before the self-review arrives (it may never come)
  if (!['self', 'manager'].includes(a.stage))
    throw new AppError('The manager review has been sent');
  const { cycle, keys } = await competencyKeys(a);
  if (input.submit) {
    checkRatings(input.ratings, keys);
    if (!input.overall) throw new AppError('Give an overall rating');
  }
  a.set('managerReview', {
    ratings: input.ratings,
    summary: input.summary ?? undefined,
    overall: input.overall,
    by: actor(req),
    submittedAt: input.submit ? new Date() : undefined,
  });
  if (input.submit) {
    const fullCycle = await ReviewCycle.findById(cycle._id).lean();
    a.inputs = await inputsFor(a.staff, fullCycle!.periodStart, fullCycle!.periodEnd);
    a.goalsSnapshot = await Goal.find({
      staff: a.staff,
      status: { $ne: 'dropped' },
      $or: [{ dueDate: null }, { dueDate: { $gte: fullCycle!.periodStart } }],
    })
      .select('title progress status dueDate weight')
      .lean();
    a.stage = 'calibration';
  }
  await a.save();
  if (input.submit) {
    await recordAudit(req, {
      action: 'performance.manager_submit',
      entity: { type: 'Appraisal', id: a._id },
      after: { overall: input.overall },
    });
  }
  return a;
};

/** HR settles the final rating (before or during calibration). */
export const calibrate = async (
  req: Request,
  id: Id,
  finalRating: number,
  note?: string | null,
) => {
  if (!isHr(req)) throw new AppError('Only HR calibrates', 403);
  const a = await appraisalOr404(id);
  if (a.stage !== 'calibration')
    throw new AppError('This review isn’t ready for calibration');
  const before = { finalRating: a.calibration?.finalRating ?? null };
  a.set('calibration', {
    finalRating,
    note: note ?? undefined,
    by: actor(req),
    at: new Date(),
  });
  await a.save();
  await recordAudit(req, {
    action: 'performance.calibrate',
    entity: { type: 'Appraisal', id: a._id },
    before,
    after: {
      finalRating,
      proposed: a.managerReview?.overall ?? null,
      note: note ?? null,
    },
  });
  return a;
};

/** The manager or HR asks colleagues for feedback (template must allow it). */
export const requestPeers = async (req: Request, id: Id, reviewerIds: string[]) => {
  const a = await appraisalOr404(id);
  const role = roleIn(req, a);
  if (role !== 'manager' && role !== 'hr')
    throw new AppError('Only their manager or HR can ask for feedback', 403);
  const { cycle } = await competencyKeys(a);
  if (!(cycle.templateSnapshot as { peerFeedback?: boolean })?.peerFeedback) {
    throw new AppError('This review doesn’t include colleague feedback');
  }
  const existing = new Set(a.peers.map((p) => String(p.reviewer)));
  const valid = await Staff.find({
    _id: { $in: reviewerIds },
    status: { $ne: 'terminated' },
  })
    .select('name email')
    .lean();
  for (const r of valid) {
    if (String(r._id) === String(a.staff) || existing.has(String(r._id))) continue;
    a.peers.push({ reviewer: r._id, requestedBy: actor(req) });
    void sendEmail({
      to: r.email,
      subject: 'A colleague asked for your feedback',
      text: `Hello ${r.name.split(' ')[0]},\n\nYou've been asked for feedback on a colleague's performance. It takes a few minutes: open Performance in StarTech Staff.\n\nStarTech HR`,
    });
  }
  if (a.peers.length > 8) throw new AppError('Ask up to 8 colleagues');
  await a.save();
  return a;
};

export const submitPeer = async (
  req: Request,
  id: Id,
  strengths: string,
  improvements: string,
) => {
  const a = await appraisalOr404(id);
  const entry = a.peers.find((p) => String(p.reviewer) === req.staff!.id);
  if (!entry) throw new AppError('No feedback was asked of you here', 404);
  if (entry.submittedAt) throw new AppError('You’ve already sent your feedback');
  await competencyKeys(a);
  entry.set({ strengths, improvements, submittedAt: new Date() });
  await a.save();
  return a;
};

export const acknowledge = async (req: Request, id: Id, comment?: string | null) => {
  const a = await appraisalOr404(id);
  if (roleIn(req, a) !== 'self') throw new AppError('This isn’t your review', 403);
  if (a.stage !== 'done') throw new AppError('Your review isn’t finished yet');
  if (a.acknowledgedAt) throw new AppError('Already acknowledged');
  a.set({ acknowledgedAt: new Date(), employeeComment: comment ?? undefined });
  await a.save();
  await recordAudit(req, {
    action: 'performance.acknowledge',
    entity: { type: 'Appraisal', id: a._id },
  });
  return a;
};

/**
 * What each viewer may see. The person sees the manager review and final
 * rating only when it's done, and peer feedback without names. Peers see
 * only their own entry.
 */
export const presentAppraisal = (
  a: AppraisalDoc,
  role: ReturnType<typeof roleIn>,
  viewerId: string,
) => {
  const o = a.toObject() as unknown as Record<string, unknown> & {
    peers: Array<Record<string, unknown>>;
  };
  if (role === 'peer') {
    return {
      _id: o._id,
      cycle: o.cycle,
      staff: o.staff,
      stage: o.stage,
      peers: o.peers.filter((p) => String(p.reviewer) === viewerId),
    };
  }
  if (role === 'self') {
    const done = a.stage === 'done';
    return {
      ...o,
      managerReview: done ? o.managerReview : undefined,
      calibration: done ? { finalRating: a.calibration?.finalRating } : undefined,
      inputs: done ? o.inputs : undefined,
      // Anonymous, and only submitted ones, once done
      peers: done
        ? o.peers
            .filter((p) => p.submittedAt)
            .map((p) => ({ strengths: p.strengths, improvements: p.improvements }))
        : [],
    };
  }
  return o;
};

// ---------- goals ----------

export const goalProgress = (
  krs: Array<{ target: number; current: number }>,
  fallback: number,
) => {
  if (!krs.length) return fallback;
  const parts = krs.map((k) =>
    k.target ? Math.max(0, Math.min(1, k.current / k.target)) : 0,
  );
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
};

/** The person, their line manager, or HR may manage someone's goals. */
export const canManageGoalsOf = async (req: Request, staffId: Id) =>
  String(staffId) === req.staff!.id ||
  isHr(req) ||
  (await lineManagerOf(staffId)) === req.staff!.id;

// ---------- PIPs ----------

export const canSeePip = (req: Request, pip: { staff: unknown; manager?: unknown }) =>
  String(pip.staff) === req.staff!.id ||
  isHr(req) ||
  (pip.manager != null && String(pip.manager) === req.staff!.id);

export const canRunPip = (req: Request, pip: { manager?: unknown }) =>
  isHr(req) || (pip.manager != null && String(pip.manager) === req.staff!.id);

interface PipInput {
  staff: string;
  reason: string;
  startDate: Date;
  endDate: Date;
  objectives: Array<{ title: string; measure?: string | null }>;
}

/** HR or the line manager opens a PIP. */
export const createPip = async (req: Request, input: PipInput) => {
  const manager = await lineManagerOf(input.staff);
  if (!isHr(req) && manager !== req.staff!.id) {
    throw new AppError('Only their manager or HR can start a plan', 403);
  }
  if (input.staff === req.staff!.id)
    throw new AppError('You can’t start a plan for yourself');
  if (input.endDate <= input.startDate)
    throw new AppError('The end date must be after the start');
  const person = await Staff.findById(input.staff).select('name email status').lean();
  if (!person || person.status === 'terminated')
    throw new AppError('Staff member not found', 404);
  if (await Pip.exists({ staff: input.staff, status: { $in: ['active', 'extended'] } })) {
    throw new AppError('They already have an active plan');
  }
  return withTransaction(async (session) => {
    const [pip] = await Pip.create(
      [
        {
          staff: input.staff,
          manager,
          reason: input.reason,
          startDate: input.startDate,
          endDate: input.endDate,
          objectives: input.objectives,
          createdBy: actor(req),
        },
      ],
      { session: session ?? undefined },
    );
    await recordAudit(
      req,
      {
        action: 'performance.pip_create',
        entity: { type: 'Pip', id: pip._id, label: person.name },
        after: { endDate: input.endDate, objectives: input.objectives.length },
      },
      { session },
    );
    return pip;
  });
};

export const pipOr404 = async (id: Id) => {
  const pip = await Pip.findById(id);
  if (!pip) throw new AppError('Plan not found', 404);
  return pip;
};

export const addCheckIn = async (
  req: Request,
  id: Id,
  input: {
    note: string;
    objectives?: Array<{ id: string; status: 'open' | 'met' | 'not_met' }>;
  },
) => {
  const pip = await pipOr404(id);
  if (!canRunPip(req, pip))
    throw new AppError('Only their manager or HR can update this plan', 403);
  if (!['active', 'extended'].includes(pip.status))
    throw new AppError('This plan is closed');
  pip.checkIns.push({ date: new Date(), note: input.note, by: actor(req) });
  for (const o of input.objectives ?? []) {
    const obj = pip.objectives.id(o.id);
    if (obj) obj.status = o.status;
  }
  await pip.save();
  await recordAudit(req, {
    action: 'performance.pip_check_in',
    entity: { type: 'Pip', id: pip._id },
    after: { objectives: input.objectives ?? [] },
  });
  return pip;
};

export const closePip = async (
  req: Request,
  id: Id,
  input: {
    outcome: 'passed' | 'failed' | 'cancelled' | 'extended';
    note: string;
    endDate?: Date | null;
  },
) => {
  const pip = await pipOr404(id);
  if (!canRunPip(req, pip))
    throw new AppError('Only their manager or HR can close this plan', 403);
  if (!['active', 'extended'].includes(pip.status))
    throw new AppError('This plan is closed');
  const before = { status: pip.status, endDate: pip.endDate };
  if (input.outcome === 'extended') {
    if (!input.endDate || input.endDate <= pip.endDate)
      throw new AppError('Choose a later end date');
    pip.endDate = input.endDate;
    pip.status = 'extended';
    pip.checkIns.push({
      date: new Date(),
      note: `Extended: ${input.note}`,
      by: actor(req),
    });
  } else {
    pip.set({
      status: input.outcome,
      outcomeNote: input.note,
      closedBy: actor(req),
      closedAt: new Date(),
    });
  }
  await pip.save();
  await recordAudit(req, {
    action: 'performance.pip_close',
    entity: { type: 'Pip', id: pip._id },
    before,
    after: { status: pip.status, endDate: pip.endDate },
  });
  return pip;
};

export const todayWorkDate = () => workDateOf(new Date());
