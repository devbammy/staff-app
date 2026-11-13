import type { Request } from 'express';
import Announcement, { TARGET_ROLES } from '../models/Announcement.js';
import Department from '../models/Department.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { recordAudit } from './auditService.js';
import { notify } from './notifyService.js';
import type { Id } from '../types/common.js';

/**
 * Announcements [3.7]. HR (`announcements:manage`) can reach everyone, any
 * departments or job roles. Team leads can post to the department(s) they
 * lead. Recipients are fixed when posted.
 */
export const canManageAll = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'announcements:manage');

const ledBy = async (staffId: Id) =>
  (await Department.find({ teamLead: staffId }).select('_id').lean()).map((d) =>
    String(d._id),
  );

export interface AnnouncementInput {
  title: string;
  body: string;
  audience: 'all' | 'departments' | 'roles';
  departments?: string[];
  roles?: Array<(typeof TARGET_ROLES)[number]>;
  requiresAck?: boolean;
  pinned?: boolean;
  expiresAt?: Date | null;
}

/** Everyone the audience covers right now (active people, not the system admin row). */
export const resolveAudience = async (
  input: Pick<AnnouncementInput, 'audience' | 'departments' | 'roles'>,
) => {
  const filter: Record<string, unknown> = {
    status: { $ne: 'terminated' },
    role: { $ne: 'admin' },
  };
  if (input.audience === 'departments')
    filter.department = { $in: input.departments ?? [] };
  if (input.audience === 'roles') filter.role = { $in: input.roles ?? [] };
  return (await Staff.find(filter).select('_id').lean()).map((s) => s._id);
};

export const publishAnnouncement = async (req: Request, input: AnnouncementInput) => {
  const hr = canManageAll(req);
  let target = input;
  if (!hr) {
    // Team leads: only the department(s) they lead
    const led = await ledBy(req.staff!.id);
    if (!led.length)
      throw new AppError('Only HR and team leads can post announcements', 403);
    const chosen =
      input.audience === 'departments' && input.departments?.length
        ? input.departments
        : led;
    if (chosen.some((d) => !led.includes(String(d)))) {
      throw new AppError('You can post to your own team only', 403);
    }
    target = {
      ...input,
      audience: 'departments',
      departments: chosen,
      roles: [],
      pinned: false,
    };
  }
  if (target.audience === 'departments' && !target.departments?.length) {
    throw new AppError('Choose at least one department');
  }
  if (target.audience === 'roles' && !target.roles?.length)
    throw new AppError('Choose at least one role');
  const recipients = await resolveAudience(target);
  if (!recipients.length) throw new AppError('No one is in that audience');

  const a = await Announcement.create({
    ...target,
    departments: target.audience === 'departments' ? target.departments : [],
    roles: target.audience === 'roles' ? target.roles : [],
    recipients,
    senderKind: hr ? 'hr' : 'team',
    sender: { id: req.staff!.id, name: req.staff!.name },
  });
  await recordAudit(req, {
    action: 'announcement.publish',
    entity: { type: 'Announcement', id: a._id, label: a.title },
    after: {
      audience: a.audience,
      recipients: recipients.length,
      requiresAck: a.requiresAck,
    },
  });
  await notify(recipients, {
    category: 'announcements',
    title: a.title,
    body: a.body.length > 300 ? `${a.body.slice(0, 297)}…` : a.body,
    link: `/announcements/${a._id}`,
    emailText: `${a.title}\n\n${a.body}\n\nFrom ${a.sender?.name}${
      a.requiresAck ? '\n\nPlease confirm you’ve read it in StarTech Staff.' : ''
    }\n\nStarTech Staff`,
  });
  return a;
};

export const announcementOr404 = async (id: Id) => {
  const a = await Announcement.findById(id);
  if (!a) throw new AppError('Announcement not found', 404);
  return a;
};

type AnnouncementDoc = InstanceType<typeof Announcement>;

/** HR sees all; team leads see their own. */
export const canSeeStats = (req: Request, a: AnnouncementDoc) =>
  canManageAll(req) || String(a.sender?.id) === req.staff!.id;

const isRecipient = (req: Request, a: AnnouncementDoc) =>
  a.recipients.some((r) => String(r) === req.staff!.id);

/** Idempotent: reading twice keeps the first time. */
export const markRead = async (req: Request, id: Id) => {
  const res = await Announcement.updateOne(
    { _id: id, recipients: req.staff!.id, 'reads.staff': { $ne: req.staff!.id } },
    { $push: { reads: { staff: req.staff!.id, at: new Date() } } },
  );
  return res.modifiedCount > 0;
};

export const acknowledge = async (req: Request, id: Id) => {
  const a = await announcementOr404(id);
  if (!isRecipient(req, a)) throw new AppError('Announcement not found', 404);
  if (!a.requiresAck) throw new AppError('This announcement doesn’t need confirming');
  await markRead(req, id);
  const res = await Announcement.updateOne(
    { _id: id, 'acks.staff': { $ne: req.staff!.id } },
    { $push: { acks: { staff: req.staff!.id, at: new Date() } } },
  );
  if (res.modifiedCount) {
    await recordAudit(req, {
      action: 'announcement.acknowledge',
      entity: { type: 'Announcement', id: a._id, label: a.title },
    });
  }
};

export const withdraw = async (req: Request, id: Id) => {
  const a = await announcementOr404(id);
  if (!canSeeStats(req, a)) throw new AppError('Announcement not found', 404);
  if (a.status === 'withdrawn') throw new AppError('Already withdrawn');
  a.set({ status: 'withdrawn', withdrawnAt: new Date() });
  await a.save();
  await recordAudit(req, {
    action: 'announcement.withdraw',
    entity: { type: 'Announcement', id: a._id, label: a.title },
  });
};

/** Remind those who haven't read (or confirmed) it. */
export const remind = async (req: Request, id: Id) => {
  const a = await announcementOr404(id);
  if (!canSeeStats(req, a)) throw new AppError('Announcement not found', 404);
  if (a.status !== 'published') throw new AppError('This announcement was withdrawn');
  const done = new Set((a.requiresAck ? a.acks : a.reads).map((r) => String(r.staff)));
  const waiting = a.recipients.filter((r) => !done.has(String(r)));
  if (!waiting.length) throw new AppError('Everyone has already seen it');
  await notify(waiting, {
    category: 'announcements',
    title: `Reminder: ${a.title}`,
    body: a.requiresAck
      ? 'Please read and confirm this announcement.'
      : 'You haven’t read this announcement yet.',
    link: `/announcements/${a._id}`,
  });
  await recordAudit(req, {
    action: 'announcement.remind',
    entity: { type: 'Announcement', id: a._id, label: a.title },
    after: { people: waiting.length },
  });
  return waiting.length;
};

/** Counts and per-department breakdown for the sender and HR. */
export const statsFor = async (a: AnnouncementDoc) => {
  const people = await Staff.find({ _id: { $in: a.recipients } })
    .select('name department')
    .populate('department', 'name')
    .lean();
  const read = new Map(a.reads.map((r) => [String(r.staff), r.at]));
  const acked = new Map(a.acks.map((r) => [String(r.staff), r.at]));
  const rows = people
    .map((p) => ({
      _id: String(p._id),
      name: p.name,
      department: (p.department as { name?: string } | null)?.name ?? null,
      readAt: read.get(String(p._id)) ?? null,
      ackAt: acked.get(String(p._id)) ?? null,
    }))
    .sort((x, y) => x.name.localeCompare(y.name));
  const depts = new Map<string, { total: number; read: number }>();
  for (const r of rows) {
    const k = r.department ?? 'No department';
    const d = depts.get(k) ?? { total: 0, read: 0 };
    d.total += 1;
    if (r.readAt) d.read += 1;
    depts.set(k, d);
  }
  return {
    total: rows.length,
    read: read.size,
    acknowledged: acked.size,
    people: rows,
    departments: [...depts]
      .map(([name, v]) => ({ name, ...v }))
      .sort((x, y) => x.name.localeCompare(y.name)),
  };
};
