import type { Request, RequestHandler } from 'express';
import Appraisal from '../models/Appraisal.js';
import Goal from '../models/Goal.js';
import Pip from '../models/Pip.js';
import ReviewCycle from '../models/ReviewCycle.js';
import ReviewTemplate from '../models/ReviewTemplate.js';
import Staff from '../models/Staff.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { recordAudit } from '../services/auditService.js';
import { reportsOf } from '../services/attendanceService.js';
import {
  acknowledge,
  addCheckIn,
  advanceCycle,
  appraisalOr404,
  calibrate,
  canManageGoalsOf,
  canRunPip,
  canSeePip,
  closePip,
  createPip,
  goalProgress,
  inputsFor,
  isHr,
  keyFor,
  launchCycle,
  listTemplates,
  pipOr404,
  presentAppraisal,
  requestPeers,
  roleIn,
  saveManager,
  saveSelf,
  submitPeer,
} from '../services/performanceService.js';

/** Performance management [3.5]: cycles, appraisals, goals, 360 feedback, PIPs. */
const me = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });
const person = 'name email jobTitle department';
const id = (req: Request) => String(req.params.id);

// ===================== templates (HR) =====================

export const getTemplates: RequestHandler = async (_req, res) => {
  try {
    res.json({ success: true, templates: await listTemplates() });
  } catch (error) {
    respondWithError(res, error, 'List review templates');
  }
};

const normaliseCompetencies = (
  list: Array<{ key?: string; name: string; description?: string | null }>,
) => {
  const seen = new Set<string>();
  return list.map((c) => {
    let key = c.key?.trim() || keyFor(c.name);
    while (seen.has(key)) key += '_2';
    seen.add(key);
    return { key, name: c.name, description: c.description ?? undefined };
  });
};

export const createTemplate: RequestHandler = async (req, res) => {
  try {
    const template = await ReviewTemplate.create({
      ...req.body,
      competencies: normaliseCompetencies(req.body.competencies),
    });
    await recordAudit(req, {
      action: 'performance.template_create',
      entity: { type: 'ReviewTemplate', id: template._id, label: template.name },
      after: { competencies: template.competencies.length },
    });
    res.status(201).json({ success: true, template });
  } catch (error) {
    respondWithError(res, error, 'Create review template');
  }
};

export const updateTemplate: RequestHandler = async (req, res) => {
  try {
    const template = await ReviewTemplate.findById(id(req));
    if (!template) throw new AppError('Template not found', 404);
    const before = {
      name: template.name,
      competencies: template.competencies.map((c) => c.name),
    };
    template.set({
      ...req.body,
      competencies: normaliseCompetencies(req.body.competencies),
    });
    await template.save();
    await recordAudit(req, {
      action: 'performance.template_update',
      entity: { type: 'ReviewTemplate', id: template._id, label: template.name },
      before,
      after: {
        name: template.name,
        competencies: template.competencies.map((c) => c.name),
      },
    });
    // Launched cycles keep their own copy, so this only affects new cycles
    res.json({ success: true, template });
  } catch (error) {
    respondWithError(res, error, 'Update review template');
  }
};

export const archiveTemplate: RequestHandler = async (req, res) => {
  try {
    const template = await ReviewTemplate.findById(id(req));
    if (!template) throw new AppError('Template not found', 404);
    if ((await ReviewTemplate.countDocuments({ active: true })) <= 1) {
      throw new AppError('Keep at least one template');
    }
    template.active = false;
    await template.save();
    await recordAudit(req, {
      action: 'performance.template_archive',
      entity: { type: 'ReviewTemplate', id: template._id, label: template.name },
    });
    res.json({ success: true });
  } catch (error) {
    respondWithError(res, error, 'Archive review template');
  }
};

// ===================== cycles (HR) =====================

const stageCounts = async (cycleIds: unknown[]) => {
  const rows = await Appraisal.aggregate<{
    _id: { cycle: unknown; stage: string };
    n: number;
  }>([
    { $match: { cycle: { $in: cycleIds } } },
    { $group: { _id: { cycle: '$cycle', stage: '$stage' }, n: { $sum: 1 } } },
  ]);
  const out = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const k = String(r._id.cycle);
    out.set(k, { ...(out.get(k) ?? {}), [r._id.stage]: r.n });
  }
  return out;
};

export const listCycles: RequestHandler = async (_req, res) => {
  try {
    const cycles = await ReviewCycle.find()
      .sort({ periodEnd: -1, createdAt: -1 })
      .populate('template', 'name')
      .populate('departments', 'name')
      .lean();
    const counts = await stageCounts(cycles.map((c) => c._id));
    res.json({
      success: true,
      cycles: cycles.map((c) => ({ ...c, stages: counts.get(String(c._id)) ?? {} })),
    });
  } catch (error) {
    respondWithError(res, error, 'List review cycles');
  }
};

export const createCycle: RequestHandler = async (req, res) => {
  try {
    if (!(await ReviewTemplate.exists({ _id: req.body.template, active: true }))) {
      throw new AppError('Choose a template');
    }
    const cycle = await ReviewCycle.create({ ...req.body, createdBy: me(req) });
    await recordAudit(req, {
      action: 'performance.cycle_create',
      entity: { type: 'ReviewCycle', id: cycle._id, label: cycle.name },
      after: { periodStart: cycle.periodStart, periodEnd: cycle.periodEnd },
    });
    res.status(201).json({ success: true, cycle });
  } catch (error) {
    respondWithError(res, error, 'Create review cycle');
  }
};

export const updateCycle: RequestHandler = async (req, res) => {
  try {
    const cycle = await ReviewCycle.findById(id(req));
    if (!cycle) throw new AppError('Review cycle not found', 404);
    if (cycle.status !== 'draft') {
      // After launch only the due dates can move
      cycle.set({
        selfDue: req.body.selfDue,
        managerDue: req.body.managerDue,
        name: req.body.name,
      });
    } else {
      cycle.set(req.body);
    }
    await cycle.save();
    await recordAudit(req, {
      action: 'performance.cycle_update',
      entity: { type: 'ReviewCycle', id: cycle._id, label: cycle.name },
      after: { selfDue: cycle.selfDue, managerDue: cycle.managerDue },
    });
    res.json({ success: true, cycle });
  } catch (error) {
    respondWithError(res, error, 'Update review cycle');
  }
};

export const deleteDraftCycle: RequestHandler = async (req, res) => {
  try {
    const cycle = await ReviewCycle.findById(id(req));
    if (!cycle) throw new AppError('Review cycle not found', 404);
    if (cycle.status !== 'draft') throw new AppError('Only a draft cycle can be deleted');
    await cycle.deleteOne();
    await recordAudit(req, {
      action: 'performance.cycle_delete',
      entity: { type: 'ReviewCycle', id: cycle._id, label: cycle.name },
    });
    res.json({ success: true });
  } catch (error) {
    respondWithError(res, error, 'Delete review cycle');
  }
};

export const launch: RequestHandler = async (req, res) => {
  try {
    const people = await launchCycle(req, id(req));
    res.json({ success: true, people });
  } catch (error) {
    respondWithError(res, error, 'Launch review cycle');
  }
};

export const advance: RequestHandler = async (req, res) => {
  try {
    const cycle = await advanceCycle(req, id(req), req.body.to);
    res.json({ success: true, cycle });
  } catch (error) {
    respondWithError(res, error, 'Advance review cycle');
  }
};

/** One cycle with everyone's review: progress and the calibration grid. */
export const getCycle: RequestHandler = async (req, res) => {
  try {
    const cycle = await ReviewCycle.findById(id(req))
      .populate('departments', 'name')
      .lean();
    if (!cycle) throw new AppError('Review cycle not found', 404);
    const appraisals = await Appraisal.find({ cycle: cycle._id })
      .select(
        'staff manager stage self.submittedAt managerReview.overall managerReview.submittedAt calibration peers.submittedAt acknowledgedAt',
      )
      .populate({
        path: 'staff',
        select: person,
        populate: { path: 'department', select: 'name' },
      })
      .populate('manager', 'name')
      .lean();
    appraisals.sort((a, b) =>
      String((a.staff as { name?: string })?.name ?? '').localeCompare(
        String((b.staff as { name?: string })?.name ?? ''),
      ),
    );
    // Rating distribution: proposed (manager) vs final
    const distribution = [1, 2, 3, 4, 5].map((r) => ({
      rating: r,
      proposed: appraisals.filter((a) => a.managerReview?.overall === r).length,
      final: appraisals.filter(
        (a) =>
          (a.calibration?.finalRating ?? a.managerReview?.overall) === r &&
          a.stage !== 'self' &&
          a.stage !== 'manager',
      ).length,
    }));
    res.json({ success: true, cycle, appraisals, distribution });
  } catch (error) {
    respondWithError(res, error, 'Get review cycle');
  }
};

// ===================== appraisals =====================

/** My reviews, feedback asked of me, my goals and any plan I'm on. */
export const myPerformance: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    const [mine, asked, goals, pips] = await Promise.all([
      Appraisal.find({ staff: staffId })
        .sort({ createdAt: -1 })
        .populate('cycle', 'name kind periodStart periodEnd selfDue status')
        .populate('manager', 'name'),
      Appraisal.find({ 'peers.reviewer': staffId })
        .populate('cycle', 'name status')
        .populate('staff', 'name jobTitle')
        .lean(),
      Goal.find({ staff: staffId, status: { $ne: 'dropped' } })
        .sort({ status: 1, dueDate: 1 })
        .lean(),
      Pip.find({ staff: staffId })
        .sort({ createdAt: -1 })
        .populate('manager', 'name')
        .lean(),
    ]);
    res.json({
      success: true,
      reviews: mine.map((a) => presentAppraisal(a, 'self', staffId)),
      feedbackRequests: asked
        .filter((a) =>
          ['open', 'calibration'].includes(
            (a.cycle as { status?: string })?.status ?? '',
          ),
        )
        .map((a) => {
          const p = a.peers.find((x) => String(x.reviewer) === staffId)!;
          return {
            appraisal: a._id,
            cycle: a.cycle,
            staff: a.staff,
            submittedAt: p.submittedAt ?? null,
          };
        }),
      goals,
      pips,
    });
  } catch (error) {
    respondWithError(res, error, 'My performance');
  }
};

/** Team leads: their people's reviews, goals and plans. HR sees everyone via the cycle view. */
export const teamPerformance: RequestHandler = async (req, res) => {
  try {
    const leadId = req.staff!.id;
    const reports = await reportsOf(leadId);
    const [reviews, goals, pips, people] = await Promise.all([
      Appraisal.find({ manager: leadId })
        .select(
          'cycle staff stage self.submittedAt managerReview.overall managerReview.submittedAt calibration.finalRating peers',
        )
        .sort({ createdAt: -1 })
        .populate('cycle', 'name status periodStart periodEnd managerDue')
        .populate('staff', 'name jobTitle')
        .lean(),
      Goal.find({ staff: { $in: reports }, status: { $ne: 'dropped' } })
        .sort({ dueDate: 1 })
        .lean(),
      Pip.find({ manager: leadId })
        .sort({ createdAt: -1 })
        .populate('staff', 'name jobTitle')
        .lean(),
      Staff.find({ _id: { $in: reports } })
        .select('name jobTitle')
        .sort({ name: 1 })
        .lean(),
    ]);
    res.json({
      success: true,
      people,
      reviews: reviews.map((r) => ({
        ...r,
        peers: r.peers.map((p) => ({
          reviewer: p.reviewer,
          submittedAt: p.submittedAt ?? null,
        })),
      })),
      goals,
      pips,
    });
  } catch (error) {
    respondWithError(res, error, 'Team performance');
  }
};

/** One review, shaped for whoever is looking. */
export const getAppraisal: RequestHandler = async (req, res) => {
  try {
    const a = await appraisalOr404(id(req));
    const role = roleIn(req, a);
    if (!role) throw new AppError('Review not found', 404);
    const cycle = await ReviewCycle.findById(a.cycle)
      .select(
        'name kind periodStart periodEnd selfDue managerDue status templateSnapshot',
      )
      .lean();
    const [staff, manager] = await Promise.all([
      Staff.findById(a.staff).select(person).populate('department', 'name').lean(),
      a.manager ? Staff.findById(a.manager).select('name').lean() : null,
    ]);
    const body: Record<string, unknown> = {
      appraisal: presentAppraisal(a, role, req.staff!.id),
      cycle,
      staff,
      manager,
      role,
    };
    // Reviewers see live goals and evidence until they're snapshotted
    if ((role === 'manager' || role === 'hr') && cycle) {
      if (!a.inputs)
        body.inputs = await inputsFor(a.staff, cycle.periodStart, cycle.periodEnd);
      if (!a.goalsSnapshot) {
        body.goals = await Goal.find({ staff: a.staff, status: { $ne: 'dropped' } })
          .select('title progress status dueDate weight')
          .lean();
      }
      // Names of colleagues asked, for the reviewer
      const ids = a.peers.map((p) => p.reviewer);
      body.peerNames = Object.fromEntries(
        (
          await Staff.find({ _id: { $in: ids } })
            .select('name')
            .lean()
        ).map((s) => [String(s._id), s.name]),
      );
    }
    if (
      role === 'self' &&
      cycle &&
      (cycle.templateSnapshot as { includeGoals?: boolean })?.includeGoals
    ) {
      body.goals = await Goal.find({ staff: a.staff, status: { $ne: 'dropped' } })
        .select('title progress status dueDate weight')
        .lean();
    }
    res.json({ success: true, ...body });
  } catch (error) {
    respondWithError(res, error, 'Get review');
  }
};

const respondWith =
  (label: string, fn: (req: Request) => Promise<unknown>): RequestHandler =>
  async (req, res) => {
    try {
      const a = await fn(req);
      res.json({ success: true, appraisal: a });
    } catch (error) {
      respondWithError(res, error, label);
    }
  };

export const putSelf = respondWith('Save self-review', (req) =>
  saveSelf(req, id(req), req.body),
);
export const putManager = respondWith('Save manager review', (req) =>
  saveManager(req, id(req), req.body),
);
export const postCalibrate = respondWith('Calibrate review', (req) =>
  calibrate(req, id(req), req.body.finalRating, req.body.note),
);
export const postPeers = respondWith('Ask for feedback', (req) =>
  requestPeers(req, id(req), req.body.reviewers),
);
export const postPeerFeedback = respondWith('Send feedback', async (req) => {
  await submitPeer(req, id(req), req.body.strengths, req.body.improvements);
  return null;
});
export const postAcknowledge = respondWith('Acknowledge review', async (req) => {
  const a = await acknowledge(req, id(req), req.body.comment);
  return presentAppraisal(a, 'self', req.staff!.id);
});

// ===================== goals =====================

export const listGoals: RequestHandler = async (req, res) => {
  try {
    const staffId = typeof req.query.staff === 'string' ? req.query.staff : req.staff!.id;
    if (!(await canManageGoalsOf(req, staffId))) throw new AppError('Not allowed', 403);
    const goals = await Goal.find({ staff: staffId })
      .sort({ status: 1, dueDate: 1 })
      .lean();
    res.json({ success: true, goals });
  } catch (error) {
    respondWithError(res, error, 'List goals');
  }
};

export const createGoal: RequestHandler = async (req, res) => {
  try {
    const staffId = req.body.staff ?? req.staff!.id;
    if (!(await canManageGoalsOf(req, staffId))) throw new AppError('Not allowed', 403);
    if (!(await Staff.exists({ _id: staffId, status: { $ne: 'terminated' } }))) {
      throw new AppError('Staff member not found', 404);
    }
    const progress = goalProgress(req.body.keyResults ?? [], req.body.progress ?? 0);
    const goal = await Goal.create({
      ...req.body,
      staff: staffId,
      progress,
      createdBy: me(req),
    });
    res.status(201).json({ success: true, goal });
  } catch (error) {
    respondWithError(res, error, 'Create goal');
  }
};

export const updateGoal: RequestHandler = async (req, res) => {
  try {
    const goal = await Goal.findById(id(req));
    if (!goal) throw new AppError('Goal not found', 404);
    if (!(await canManageGoalsOf(req, goal.staff)))
      throw new AppError('Not allowed', 403);
    goal.set(req.body);
    goal.progress = goalProgress(
      goal.keyResults.map((k) => ({ target: k.target, current: k.current ?? 0 })),
      goal.status === 'done' && !goal.keyResults.length ? 100 : goal.progress,
    );
    await goal.save();
    res.json({ success: true, goal });
  } catch (error) {
    respondWithError(res, error, 'Update goal');
  }
};

// ===================== PIPs =====================

export const listPips: RequestHandler = async (req, res) => {
  try {
    const filter = isHr(req) ? {} : { manager: req.staff!.id };
    const pips = await Pip.find(filter)
      .sort({ status: 1, endDate: 1 })
      .populate('staff', 'name jobTitle')
      .populate('manager', 'name')
      .lean();
    res.json({ success: true, pips });
  } catch (error) {
    respondWithError(res, error, 'List plans');
  }
};

export const getPip: RequestHandler = async (req, res) => {
  try {
    const pip = await pipOr404(id(req));
    if (!canSeePip(req, pip)) throw new AppError('Plan not found', 404);
    await pip.populate([
      { path: 'staff', select: 'name jobTitle' },
      { path: 'manager', select: 'name' },
    ]);
    res.json({ success: true, pip, canManage: canRunPip(req, pip) });
  } catch (error) {
    respondWithError(res, error, 'Get plan');
  }
};

export const postPip: RequestHandler = async (req, res) => {
  try {
    res.status(201).json({ success: true, pip: await createPip(req, req.body) });
  } catch (error) {
    respondWithError(res, error, 'Start plan');
  }
};

export const postCheckIn: RequestHandler = async (req, res) => {
  try {
    res.json({ success: true, pip: await addCheckIn(req, id(req), req.body) });
  } catch (error) {
    respondWithError(res, error, 'Plan check-in');
  }
};

export const postClosePip: RequestHandler = async (req, res) => {
  try {
    res.json({ success: true, pip: await closePip(req, id(req), req.body) });
  } catch (error) {
    respondWithError(res, error, 'Close plan');
  }
};
