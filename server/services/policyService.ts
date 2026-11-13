import type { Request } from 'express';
import Checklist from '../models/Checklist.js';
import Policy, { PolicyAck } from '../models/Policy.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { signedDownloadUrl, uploadPrivateFile } from '../lib/storage.js';
import { recordAudit } from './auditService.js';
import { notify } from './notifyService.js';
import type { Id } from '../types/common.js';

/**
 * Policy acknowledgement [3.7]. The two PDFs shipped in client/public are
 * seeded as version 1. Acknowledgements are per version and never edited.
 */
export const BUILT_IN = [
  {
    key: 'rules-2026',
    title: 'Rules and regulations 2026',
    summary: 'Attendance, conduct, dress code and the penalties that apply.',
    url: '/Rules_and_Regulation_2026.pdf',
  },
  {
    key: 'hr-policy-guide',
    title: 'HR policy guide',
    summary: 'Leave, pay, benefits, performance and how HR works, explained.',
    url: '/StarTechOne_Full_HR_Policy_Explanatory_Guide.pdf',
  },
];

export const ensurePolicies = async () => {
  for (const p of BUILT_IN) {
    await Policy.updateOne(
      { key: p.key },
      {
        $setOnInsert: {
          ...p,
          version: 1,
          requiresAck: true,
          publishedAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
      { upsert: true },
    );
  }
};

const activeStaff = () =>
  Staff.find({ status: { $ne: 'terminated' }, role: { $ne: 'admin' } }).select(
    '_id name department',
  );

/** Policies with this person's acknowledgement of the current version. */
export const policiesFor = async (staffId: Id) => {
  await ensurePolicies();
  const [policies, acks] = await Promise.all([
    Policy.find({ active: true }).sort({ title: 1 }).lean(),
    PolicyAck.find({ staff: staffId }).lean(),
  ]);
  const acked = new Map(acks.map((a) => [`${a.policy}:${a.version}`, a.at]));
  return policies.map((p) => ({
    ...p,
    file: p.file ? { bytes: p.file.bytes, format: p.file.format } : null,
    acknowledgedAt: acked.get(`${p._id}:${p.version}`) ?? null,
    // An earlier version was accepted
    previouslyAcknowledged: acks.some(
      (a) => String(a.policy) === String(p._id) && a.version < p.version,
    ),
  }));
};

export const policyOr404 = async (id: Id) => {
  const p = await Policy.findById(id);
  if (!p || !p.active) throw new AppError('Policy not found', 404);
  return p;
};

/** A link to open the document (signed for uploads). */
export const policyLink = (p: InstanceType<typeof Policy>) => {
  if (p.file) return signedDownloadUrl(p.file, 600);
  if (p.url) return p.url;
  throw new AppError('This policy has no document', 404);
};

export const acknowledgePolicy = async (req: Request, id: Id) => {
  const p = await policyOr404(id);
  if (!p.requiresAck) throw new AppError('This policy doesn’t need acknowledging');
  const res = await PolicyAck.updateOne(
    { policy: p._id, version: p.version, staff: req.staff!.id },
    { $setOnInsert: { at: new Date() } },
    { upsert: true },
  );
  if (res.upsertedCount) {
    await recordAudit(req, {
      action: 'policy.acknowledge',
      entity: { type: 'Policy', id: p._id, label: `${p.title} v${p.version}` },
    });
    await tickOnboardingIfDone(req);
  }
};

/**
 * When a new starter has accepted every required policy, tick their
 * onboarding item about the handbook and policies [3.6].
 */
const tickOnboardingIfDone = async (req: Request) => {
  const outstanding = (await policiesFor(req.staff!.id)).filter(
    (p) => p.requiresAck && !p.acknowledgedAt,
  );
  if (outstanding.length) return;
  const list = await Checklist.findOne({
    staff: req.staff!.id,
    kind: 'onboarding',
    status: 'open',
  });
  const item = list?.items.find(
    (i) => i.owner === 'employee' && !i.done && /polic|handbook/i.test(i.title),
  );
  if (!list || !item) return;
  item.set({
    done: true,
    doneAt: new Date(),
    doneBy: { id: req.staff!.id, name: req.staff!.name },
  });
  if (list.items.every((i) => i.done))
    list.set({ status: 'complete', completedAt: new Date() });
  await list.save();
};

interface PolicyInput {
  title: string;
  summary?: string | null;
  requiresAck: boolean;
  versionNote?: string | null;
}

export const createPolicy = async (
  req: Request,
  input: PolicyInput,
  file?: Express.Multer.File,
) => {
  if (!file) throw new AppError('Attach the policy document (PDF)');
  const stored = await uploadPrivateFile(file.path, 'policies');
  const p = await Policy.create({
    ...input,
    summary: input.summary ?? undefined,
    versionNote: input.versionNote ?? undefined,
    file: stored,
    publishedAt: new Date(),
    publishedBy: { id: req.staff!.id, name: req.staff!.name },
  });
  await recordAudit(req, {
    action: 'policy.publish',
    entity: { type: 'Policy', id: p._id, label: p.title },
    after: { version: 1, requiresAck: p.requiresAck },
  });
  await announcePolicy(p, false);
  return p;
};

/** A new version: new file and note; everyone acknowledges again. */
export const newVersion = async (
  req: Request,
  id: Id,
  input: PolicyInput,
  file?: Express.Multer.File,
) => {
  const p = await policyOr404(id);
  if (!file) throw new AppError('Attach the new version (PDF)');
  const stored = await uploadPrivateFile(file.path, 'policies');
  const before = { version: p.version };
  p.set({
    title: input.title,
    summary: input.summary ?? p.summary,
    requiresAck: input.requiresAck,
    versionNote: input.versionNote ?? undefined,
    file: stored,
    url: undefined,
    version: p.version + 1,
    publishedAt: new Date(),
    publishedBy: { id: req.staff!.id, name: req.staff!.name },
  });
  await p.save();
  await recordAudit(req, {
    action: 'policy.new_version',
    entity: { type: 'Policy', id: p._id, label: p.title },
    before,
    after: { version: p.version, note: input.versionNote ?? null },
  });
  await announcePolicy(p, true);
  return p;
};

const announcePolicy = async (p: InstanceType<typeof Policy>, updated: boolean) => {
  const people = (await activeStaff().lean()).map((s) => s._id);
  await notify(people, {
    category: 'policies',
    title: updated ? `Updated policy: ${p.title}` : `New policy: ${p.title}`,
    body: [
      p.versionNote,
      p.requiresAck ? 'Please read it and confirm in StarTech Staff.' : null,
    ]
      .filter(Boolean)
      .join(' '),
    link: '/staff/rules',
  });
};

export const archivePolicy = async (req: Request, id: Id) => {
  const p = await policyOr404(id);
  p.active = false;
  await p.save();
  await recordAudit(req, {
    action: 'policy.archive',
    entity: { type: 'Policy', id: p._id, label: p.title },
  });
};

/** Per policy: how many active people have acknowledged the current version, and who hasn't. */
export const acknowledgementReport = async () => {
  await ensurePolicies();
  const [policies, people] = await Promise.all([
    Policy.find({ active: true }).sort({ title: 1 }).lean(),
    activeStaff().populate('department', 'name').lean(),
  ]);
  const acks = await PolicyAck.find({
    policy: { $in: policies.map((p) => p._id) },
  }).lean();
  return policies.map((p) => {
    const done = new Map(
      acks
        .filter((a) => String(a.policy) === String(p._id) && a.version === p.version)
        .map((a) => [String(a.staff), a.at]),
    );
    const waiting = people.filter((s) => !done.has(String(s._id)));
    return {
      _id: p._id,
      title: p.title,
      version: p.version,
      publishedAt: p.publishedAt,
      requiresAck: p.requiresAck,
      total: people.length,
      acknowledged: people.length - waiting.length,
      waiting: waiting
        .map((s) => ({
          _id: s._id,
          name: s.name,
          department: (s.department as { name?: string } | null)?.name ?? null,
        }))
        .sort((x, y) => x.name.localeCompare(y.name)),
    };
  });
};

export const remindPolicy = async (req: Request, id: Id) => {
  const p = await policyOr404(id);
  if (!p.requiresAck) throw new AppError('This policy doesn’t need acknowledging');
  const report = (await acknowledgementReport()).find(
    (r) => String(r._id) === String(p._id),
  )!;
  if (!report.waiting.length) throw new AppError('Everyone has acknowledged it');
  await notify(
    report.waiting.map((w) => w._id),
    {
      category: 'policies',
      title: `Please read and accept: ${p.title}`,
      link: '/staff/rules',
    },
  );
  await recordAudit(req, {
    action: 'policy.remind',
    entity: { type: 'Policy', id: p._id, label: p.title },
    after: { people: report.waiting.length },
  });
  return report.waiting.length;
};
