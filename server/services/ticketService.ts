import type { Request } from 'express';
import Staff from '../models/Staff.js';
import Ticket, { type Priority, type TicketStatus } from '../models/Ticket.js';
import { AppError } from '../lib/errors.js';
import { hasPermission, ROLE_PERMISSIONS } from '../lib/permissions.js';
import { recordAudit } from './auditService.js';
import { notify } from './notifyService.js';
import { getSettings } from './settingsService.js';
import type { Id } from '../types/common.js';

/**
 * Help desk [3.7]. Agents have `tickets:manage`. Deadlines come from
 * Settings → help desk (hours, calendar time) and are worked out from when
 * the ticket was raised. Internal notes are stripped for requesters.
 */
export const isAgent = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'tickets:manage');
const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });
const HOUR = 60 * 60 * 1000;
const OPEN: TicketStatus[] = ['open', 'in_progress', 'waiting'];

type TicketDoc = InstanceType<typeof Ticket>;

const dueDates = async (from: Date, priority: Priority) => {
  const sla = (await getSettings()).helpdesk.sla[priority];
  return {
    responseDueAt: new Date(from.getTime() + sla.response * HOUR),
    resolveDueAt: new Date(from.getTime() + sla.resolve * HOUR),
  };
};

/** Agent ids (for unassigned tickets) */
export const agents = async () => {
  const roles = (
    Object.keys(ROLE_PERMISSIONS) as Array<keyof typeof ROLE_PERMISSIONS>
  ).filter((r) => ROLE_PERMISSIONS[r].includes('tickets:manage'));
  return Staff.find({ adminRole: { $in: roles }, status: { $ne: 'terminated' } })
    .select('name email')
    .sort({ name: 1 })
    .lean();
};

export const ticketOr404 = async (id: Id) => {
  const t = await Ticket.findById(id);
  if (!t) throw new AppError('Ticket not found', 404);
  return t;
};

const isOwner = (req: Request, t: TicketDoc) => String(t.createdBy) === req.staff!.id;

export const canSee = (req: Request, t: TicketDoc) => isAgent(req) || isOwner(req, t);

export const createTicket = async (
  req: Request,
  input: { title: string; category: string; priority?: Priority; message: string },
) => {
  // Requesters can say it's urgent-ish; only agents set "urgent"
  const priority: Priority =
    input.priority === 'urgent' && !isAgent(req) ? 'high' : (input.priority ?? 'normal');
  const now = new Date();
  const t = await Ticket.create({
    title: input.title,
    category: input.category,
    priority,
    createdBy: req.staff!.id,
    messages: [{ senderRole: 'staff', message: input.message, author: actor(req) }],
    ...(await dueDates(now, priority)),
  });
  await notify(
    (await agents()).map((a) => a._id),
    {
      category: 'helpdesk',
      title: `New ticket: ${t.title}`,
      body: `From ${req.staff!.name}`,
      link: `/admin/manage-tickets?open=${t._id}`,
    },
  );
  return t;
};

export const addMessage = async (
  req: Request,
  id: Id,
  input: { message: string; internal?: boolean },
) => {
  const t = await ticketOr404(id);
  if (!canSee(req, t)) throw new AppError('Ticket not found', 404);
  if (t.status === 'closed')
    throw new AppError('This ticket is closed. Raise a new one if you still need help.');
  const agent = isAgent(req) && !isOwner(req, t);
  const internal = agent && Boolean(input.internal);
  t.messages.push({
    senderRole: agent ? 'admin' : 'staff',
    message: input.message,
    author: actor(req),
    internal,
  });
  if (agent && !internal) {
    if (!t.firstResponseAt) t.firstResponseAt = new Date();
    if (t.status === 'open') t.status = 'in_progress';
    if (!t.assignee) t.assignee = req.staff!.id as never;
  }
  if (!agent && (t.status === 'waiting' || t.status === 'resolved')) {
    // Their reply puts it back in the queue
    t.status = 'open';
    t.set('resolvedAt', undefined);
  }
  await t.save();
  if (agent && !internal) {
    await notify([t.createdBy], {
      category: 'helpdesk',
      title: `Reply on your ticket: ${t.title}`,
      body:
        input.message.length > 200 ? `${input.message.slice(0, 197)}…` : input.message,
      link: `/staff/tickets/${t._id}`,
    });
  } else if (!agent) {
    await notify(t.assignee ? [t.assignee] : (await agents()).map((a) => a._id), {
      category: 'helpdesk',
      title: `${req.staff!.name} replied: ${t.title}`,
      link: `/admin/manage-tickets?open=${t._id}`,
    });
  }
  return t;
};

/** Agents: status, priority, category, assignee. */
export const updateTicket = async (
  req: Request,
  id: Id,
  input: {
    status?: TicketStatus;
    priority?: Priority;
    category?: string;
    assignee?: string | null;
  },
) => {
  const t = await ticketOr404(id);
  const before = {
    status: t.status,
    priority: t.priority,
    category: t.category,
    assignee: t.assignee,
  };
  if (input.assignee !== undefined) {
    if (
      input.assignee &&
      !(await agents()).some((a) => String(a._id) === input.assignee)
    ) {
      throw new AppError('Assign it to someone on the help desk');
    }
    t.set('assignee', input.assignee || null);
  }
  if (input.priority && input.priority !== t.priority) {
    t.priority = input.priority;
    // Deadlines follow the new priority, still counted from when it was raised
    t.set(await dueDates(t.createdAt, input.priority));
  }
  if (input.category) t.category = input.category;
  if (input.status && input.status !== t.status) {
    t.status = input.status;
    if (input.status === 'resolved') t.resolvedAt = new Date();
    if (input.status === 'closed') t.closedAt = new Date();
    if (OPEN.includes(input.status)) t.set('resolvedAt', undefined);
  }
  await t.save();
  await recordAudit(req, {
    action: 'ticket.update',
    entity: { type: 'Ticket', id: t._id, label: t.title },
    before,
    after: {
      status: t.status,
      priority: t.priority,
      category: t.category,
      assignee: t.assignee,
    },
  });
  if (
    input.assignee &&
    String(before.assignee) !== input.assignee &&
    input.assignee !== req.staff!.id
  ) {
    await notify([input.assignee], {
      category: 'approvals',
      title: `Ticket assigned to you: ${t.title}`,
      link: `/admin/manage-tickets?open=${t._id}`,
    });
  }
  if (input.status === 'resolved' && before.status !== 'resolved') {
    await notify([t.createdBy], {
      category: 'helpdesk',
      title: `Resolved: ${t.title}`,
      body: 'Reply if it isn’t sorted and we’ll reopen it.',
      link: `/staff/tickets/${t._id}`,
    });
  }
  return t;
};

/** The requester closes their own ticket. */
export const closeOwn = async (req: Request, id: Id) => {
  const t = await ticketOr404(id);
  if (!isOwner(req, t)) throw new AppError('Ticket not found', 404);
  if (t.status === 'closed') return t;
  t.set({ status: 'closed', closedAt: new Date() });
  await t.save();
  return t;
};

/** Deadlines as the viewer should see them. */
export const slaOf = (t: {
  status: string;
  responseDueAt?: Date | null;
  resolveDueAt?: Date | null;
  firstResponseAt?: Date | null;
  resolvedAt?: Date | null;
  closedAt?: Date | null;
}) => {
  const now = Date.now();
  const responded = t.firstResponseAt?.getTime();
  const finished = (t.resolvedAt ?? t.closedAt)?.getTime();
  return {
    responseBreached: Boolean(
      t.responseDueAt && (responded ?? now) > t.responseDueAt.getTime(),
    ),
    resolveBreached: Boolean(
      t.resolveDueAt && (finished ?? now) > t.resolveDueAt.getTime(),
    ),
  };
};

/** Strip internal notes for requesters; add deadline flags. */
export const presentTicket = (req: Request, t: TicketDoc | Record<string, unknown>) => {
  const o = (
    'toObject' in t && typeof t.toObject === 'function' ? t.toObject() : t
  ) as Record<string, unknown> & {
    messages: Array<{ internal?: boolean }>;
  };
  const agent = isAgent(req);
  return {
    ...o,
    messages: agent ? o.messages : o.messages.filter((m) => !m.internal),
    ...slaOf(o as never),
  };
};
