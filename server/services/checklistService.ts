import type { ClientSession } from 'mongoose';
import type { Request } from 'express';
import Checklist, {
  ChecklistTemplate,
  type ChecklistKind,
  type ItemOwner,
} from '../models/Checklist.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { addDays } from '../lib/time.js';
import { recordAudit } from './auditService.js';
import { lineManagerOf } from './leaveRequestService.js';
import type { Id } from '../types/common.js';

/** Onboarding and offboarding checklists [3.6]. */

type Item = {
  title: string;
  description?: string;
  owner: ItemOwner;
  dueOffsetDays: number;
};

export const DEFAULT_CHECKLISTS: Record<ChecklistKind, { name: string; items: Item[] }> =
  {
    onboarding: {
      name: 'Standard onboarding',
      items: [
        { title: 'Collect signed offer letter and ID', owner: 'hr', dueOffsetDays: -5 },
        { title: 'Set up laptop, email and accounts', owner: 'it', dueOffsetDays: -2 },
        { title: 'Add to the right office for clock-in', owner: 'hr', dueOffsetDays: -1 },
        // The card is issued automatically; this is printing and handing it over
        { title: 'Print and hand over the ID card', owner: 'hr', dueOffsetDays: 0 },
        {
          title: 'Welcome and introductions to the team',
          owner: 'manager',
          dueOffsetDays: 0,
        },
        { title: 'Office tour and first lunch', owner: 'buddy', dueOffsetDays: 0 },
        {
          title: 'Fill in your profile: next of kin, bank, pension, tax ID',
          description: 'Profile in StarTech Staff. HR checks the changes.',
          owner: 'employee',
          dueOffsetDays: 3,
        },
        {
          title: 'Read and accept the staff handbook and policies',
          description: 'Policies in StarTech Staff.',
          owner: 'employee',
          dueOffsetDays: 5,
        },
        { title: 'Agree first goals', owner: 'manager', dueOffsetDays: 14 },
        { title: 'First month check-in', owner: 'manager', dueOffsetDays: 30 },
      ],
    },
    offboarding: {
      name: 'Standard offboarding',
      items: [
        { title: 'Hand over work and documents', owner: 'manager', dueOffsetDays: -5 },
        { title: 'Exit interview', owner: 'hr', dueOffsetDays: -2 },
        {
          title: 'Return laptop, ID card and other equipment',
          owner: 'it',
          dueOffsetDays: 0,
        },
        { title: 'Remove system and building access', owner: 'it', dueOffsetDays: 0 },
        {
          title: 'Final pay: salary to last day, unused leave, loan balance',
          owner: 'finance',
          dueOffsetDays: 5,
        },
        {
          title: 'Record the exit in their employment history',
          description:
            'Person page → Record a change → Exit. This also deactivates the account.',
          owner: 'hr',
          dueOffsetDays: 0,
        },
      ],
    },
  };

export const listTemplates = async (kind?: ChecklistKind) => {
  for (const k of ['onboarding', 'offboarding'] as const) {
    if (!(await ChecklistTemplate.exists({ kind: k }))) {
      await ChecklistTemplate.create({ kind: k, ...DEFAULT_CHECKLISTS[k] });
    }
  }
  return ChecklistTemplate.find({ active: true, ...(kind ? { kind } : {}) })
    .sort({ kind: 1, createdAt: 1 })
    .lean();
};

const templateFor = async (kind: ChecklistKind, templateId?: Id | null) => {
  const all = await listTemplates(kind);
  const t = templateId ? all.find((x) => String(x._id) === String(templateId)) : all[0];
  if (!t) throw new AppError('Checklist template not found', 404);
  return t;
};

interface CreateInput {
  kind: ChecklistKind;
  staff: Id;
  date: Date;
  buddy?: Id | null;
  reason?: string | null;
  template?: Id | null;
  offer?: Id | null;
}

/** Create a checklist from a template. One open checklist per kind per person. */
export const createChecklist = async (
  req: Request | null,
  input: CreateInput,
  session: ClientSession | null = null,
) => {
  if (
    await Checklist.exists({
      staff: input.staff,
      kind: input.kind,
      status: 'open',
    }).session(session)
  ) {
    throw new AppError(`They already have an open ${input.kind} checklist`);
  }
  const person = await Staff.findById(input.staff).select('name').session(session).lean();
  if (!person) throw new AppError('Staff member not found', 404);
  const t = await templateFor(input.kind, input.template);
  const manager = await lineManagerOf(input.staff);
  const [list] = await Checklist.create(
    [
      {
        kind: input.kind,
        staff: input.staff,
        date: input.date,
        manager,
        buddy: input.buddy ?? null,
        reason: input.kind === 'offboarding' ? (input.reason ?? 'other') : null,
        offer: input.offer ?? null,
        items: t.items.map((i) => ({
          title: i.title,
          description: i.description,
          owner: i.owner,
          dueOffsetDays: i.dueOffsetDays,
          dueDate: addDays(input.date, i.dueOffsetDays ?? 0),
        })),
        createdBy: req?.staff ? { id: req.staff.id, name: req.staff.name } : undefined,
      },
    ],
    { session: session ?? undefined },
  );
  await recordAudit(
    req,
    {
      action: `${input.kind}.start`,
      entity: { type: 'Checklist', id: list._id, label: person.name },
      after: { date: input.date, items: list.items.length, reason: list.reason },
    },
    { session },
  );
  return list;
};

type ChecklistDoc = InstanceType<typeof Checklist>;

/** An id whether or not the field was populated. */
const idOf = (v: unknown) =>
  v == null ? null : String((v as { _id?: unknown })._id ?? v);

export const isHrUser = (req: Request) =>
  hasPermission(req.staff!.adminRole, 'recruitment:manage');
const isFinance = (req: Request) => hasPermission(req.staff!.adminRole, 'payroll:manage');
const isIt = (req: Request) => hasPermission(req.staff!.adminRole, 'settings:manage');

/** Which items this person may tick. */
export const canTick = (req: Request, list: ChecklistDoc, owner: ItemOwner) => {
  const me = req.staff!.id;
  if (isHrUser(req)) return true;
  if (owner === 'employee') return idOf(list.staff) === me;
  if (owner === 'manager') return idOf(list.manager) === me;
  if (owner === 'buddy') return idOf(list.buddy) === me;
  if (owner === 'finance') return isFinance(req);
  if (owner === 'it') return isIt(req);
  return false;
};

/** HR, the person, their manager and buddy can open a checklist. */
export const canSee = (req: Request, list: ChecklistDoc) => {
  const me = req.staff!.id;
  return (
    isHrUser(req) ||
    isFinance(req) ||
    idOf(list.staff) === me ||
    idOf(list.manager) === me ||
    idOf(list.buddy) === me
  );
};

export const checklistOr404 = async (id: Id) => {
  const list = await Checklist.findById(id);
  if (!list) throw new AppError('Checklist not found', 404);
  return list;
};

export const tickItem = async (
  req: Request,
  id: Id,
  itemId: Id,
  input: { done: boolean; note?: string | null },
) => {
  const list = await checklistOr404(id);
  if (!canSee(req, list)) throw new AppError('Checklist not found', 404);
  if (list.status !== 'open') throw new AppError('This checklist is closed');
  const item = list.items.id(itemId);
  if (!item) throw new AppError('Item not found', 404);
  if (!canTick(req, list, item.owner as ItemOwner)) {
    throw new AppError('Someone else ticks this one', 403);
  }
  item.set({
    done: input.done,
    doneAt: input.done ? new Date() : undefined,
    doneBy: input.done ? { id: req.staff!.id, name: req.staff!.name } : undefined,
    note: input.note ?? item.note,
  });
  // Complete when every item is ticked
  if (list.items.every((i) => i.done)) {
    list.status = 'complete';
    list.completedAt = new Date();
  }
  await list.save();
  await recordAudit(req, {
    action: `${list.kind}.item`,
    entity: { type: 'Checklist', id: list._id, label: item.title },
    after: { done: input.done, status: list.status },
  });
  return list;
};

export const saveExitInterview = async (
  req: Request,
  id: Id,
  input: {
    reasons: string[];
    comments?: string | null;
    wouldRecommend?: boolean;
    wouldReturn?: boolean;
  },
) => {
  if (!isHrUser(req)) throw new AppError('Only HR records exit interviews', 403);
  const list = await checklistOr404(id);
  if (list.kind !== 'offboarding')
    throw new AppError('Exit interviews are part of offboarding');
  list.set('exitInterview', {
    ...input,
    comments: input.comments ?? undefined,
    by: { id: req.staff!.id, name: req.staff!.name },
    at: new Date(),
  });
  // Tick the matching item if there is one
  const item = list.items.find((i) => /exit interview/i.test(i.title) && !i.done);
  if (item)
    item.set({
      done: true,
      doneAt: new Date(),
      doneBy: { id: req.staff!.id, name: req.staff!.name },
    });
  await list.save();
  // Content isn't copied into the audit log: it's personal feedback
  await recordAudit(req, {
    action: 'offboarding.exit_interview',
    entity: { type: 'Checklist', id: list._id },
  });
  return list;
};

export const cancelChecklist = async (req: Request, id: Id, note?: string | null) => {
  if (!isHrUser(req)) throw new AppError('Only HR can cancel a checklist', 403);
  const list = await checklistOr404(id);
  if (list.status !== 'open') throw new AppError('This checklist is closed');
  list.status = 'cancelled';
  await list.save();
  await recordAudit(req, {
    action: `${list.kind}.cancel`,
    entity: { type: 'Checklist', id: list._id },
    after: { note: note ?? null },
  });
  return list;
};

/** The exit interview is HR-only: strip it for everyone else. */
export const presentChecklist = (req: Request, list: ChecklistDoc) => {
  const o = list.toObject() as unknown as Record<string, unknown> & {
    items: Array<Record<string, unknown>>;
  };
  if (!isHrUser(req)) delete o.exitInterview;
  return {
    ...o,
    items: o.items.map((i) => ({
      ...i,
      canTick: canTick(req, list, i.owner as ItemOwner),
    })),
  };
};
