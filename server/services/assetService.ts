import type { Request } from 'express';
import Asset, { type AssetStatus } from '../models/Asset.js';
import Checklist from '../models/Checklist.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';
import { notify } from './notifyService.js';
import type { Id } from '../types/common.js';

/**
 * The asset register [3.8]. HR (`assets:manage`) adds, assigns and takes
 * items back; people see what they hold and confirm they've received it.
 * Returning a leaver's last item ticks their offboarding equipment item.
 */
const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });

const PREFIX: Record<string, string> = {
  laptop: 'LAP',
  phone: 'PHN',
  tablet: 'TAB',
  monitor: 'MON',
  accessory: 'ACC',
  id_card: 'IDC',
  vehicle: 'VEH',
  furniture: 'FUR',
  other: 'OTH',
};

/** Next free tag for a category, e.g. STO-LAP-0013 */
export const nextTag = async (category: string) => {
  const prefix = `STO-${PREFIX[category] ?? 'OTH'}-`;
  const last = await Asset.find({ tag: { $regex: `^${prefix}\\d+$` } })
    .select('tag')
    .lean();
  const max = last.reduce(
    (m, a) => Math.max(m, Number(a.tag.slice(prefix.length)) || 0),
    0,
  );
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
};

export interface AssetInput {
  tag?: string | null;
  name: string;
  category: string;
  make?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  purchaseDate?: Date | null;
  cost?: number | null;
  supplier?: string | null;
  warrantyUntil?: Date | null;
  condition?: string;
  location?: string | null;
  notes?: string | null;
}

const clean = (input: AssetInput) =>
  Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v ?? undefined]));

export const createAsset = async (req: Request, input: AssetInput) => {
  const tag = input.tag?.trim() || (await nextTag(input.category));
  if (await Asset.exists({ tag: tag.toUpperCase() }))
    throw new AppError(`Tag ${tag} is already used`);
  const a = await Asset.create({
    ...clean(input),
    tag,
    history: [
      {
        event: 'added',
        condition: input.condition ?? 'good',
        by: actor(req),
        at: new Date(),
      },
    ],
  });
  await recordAudit(req, {
    action: 'asset.create',
    entity: { type: 'Asset', id: a._id, label: `${a.tag} ${a.name}` },
    after: {
      category: a.category,
      cost: a.cost ?? null,
      serialNumber: a.serialNumber ?? null,
    },
  });
  return a;
};

export const assetOr404 = async (id: Id) => {
  const a = await Asset.findById(id);
  if (!a) throw new AppError('Asset not found', 404);
  return a;
};

export const updateAsset = async (req: Request, id: Id, input: AssetInput) => {
  const a = await assetOr404(id);
  const before = { name: a.name, serialNumber: a.serialNumber, cost: a.cost, tag: a.tag };
  if (
    input.tag &&
    input.tag.toUpperCase() !== a.tag &&
    (await Asset.exists({ tag: input.tag.toUpperCase() }))
  ) {
    throw new AppError(`Tag ${input.tag} is already used`);
  }
  a.set({ ...clean(input), tag: input.tag?.trim() || a.tag });
  a.history.push({ event: 'updated', by: actor(req), at: new Date() });
  await a.save();
  await recordAudit(req, {
    action: 'asset.update',
    entity: { type: 'Asset', id: a._id, label: `${a.tag} ${a.name}` },
    before,
    after: { name: a.name, serialNumber: a.serialNumber, cost: a.cost, tag: a.tag },
  });
  return a;
};

export const assignAsset = async (
  req: Request,
  id: Id,
  staffId: string,
  note?: string | null,
) => {
  const a = await assetOr404(id);
  if (a.status !== 'in_stock') {
    throw new AppError(
      a.status === 'assigned'
        ? 'It’s already assigned. Take it back first.'
        : 'Only items in stock can be assigned',
    );
  }
  const person = await Staff.findById(staffId).select('name status').lean();
  if (!person || person.status === 'terminated')
    throw new AppError('Staff member not found', 404);
  const now = new Date();
  a.set({
    status: 'assigned',
    assignedTo: person._id,
    assignedAt: now,
    receivedAt: undefined,
  });
  a.history.push({
    event: 'assigned',
    staff: person._id,
    condition: a.condition,
    note: note ?? undefined,
    by: actor(req),
    at: now,
  });
  await a.save();
  await recordAudit(req, {
    action: 'asset.assign',
    entity: { type: 'Asset', id: a._id, label: `${a.tag} ${a.name}` },
    after: { staff: String(person._id), name: person.name },
  });
  await notify([person._id], {
    category: 'approvals',
    title: `${a.name} (${a.tag}) is assigned to you`,
    body: 'Please confirm you’ve received it.',
    link: '/staff/assets',
  });
  return a;
};

/** The person confirms they have it. */
export const confirmReceived = async (req: Request, id: Id) => {
  const a = await assetOr404(id);
  if (a.status !== 'assigned' || String(a.assignedTo) !== req.staff!.id) {
    throw new AppError('Asset not found', 404);
  }
  if (a.receivedAt) return a;
  a.receivedAt = new Date();
  a.history.push({
    event: 'received',
    staff: a.assignedTo!,
    by: actor(req),
    at: a.receivedAt,
  });
  await a.save();
  await recordAudit(req, {
    action: 'asset.received',
    entity: { type: 'Asset', id: a._id, label: `${a.tag} ${a.name}` },
  });
  return a;
};

/**
 * Back in stock (or to repair). When a leaver has handed back everything,
 * their offboarding item about returning equipment is ticked.
 */
export const returnAsset = async (
  req: Request,
  id: Id,
  input: { condition: string; note?: string | null; to?: 'in_stock' | 'in_repair' },
) => {
  const a = await assetOr404(id);
  if (a.status !== 'assigned' || !a.assignedTo)
    throw new AppError('It isn’t assigned to anyone');
  const from = a.assignedTo;
  const now = new Date();
  a.set({
    status: input.to ?? 'in_stock',
    condition: input.condition,
    assignedTo: null,
    assignedAt: undefined,
    receivedAt: undefined,
  });
  a.history.push({
    event: 'returned',
    staff: from,
    condition: input.condition,
    note: input.note ?? undefined,
    by: actor(req),
    at: now,
  });
  if (input.to === 'in_repair')
    a.history.push({ event: 'repair', by: actor(req), at: now });
  await a.save();
  await recordAudit(req, {
    action: 'asset.return',
    entity: { type: 'Asset', id: a._id, label: `${a.tag} ${a.name}` },
    before: { status: 'assigned', staff: String(from) },
    after: { status: a.status, condition: input.condition },
  });
  await tickOffboardingIfClear(req, from);
  return a;
};

const tickOffboardingIfClear = async (req: Request, staffId: unknown) => {
  if (await Asset.exists({ assignedTo: staffId, status: 'assigned' })) return;
  const list = await Checklist.findOne({
    staff: staffId,
    kind: 'offboarding',
    status: 'open',
  });
  const item = list?.items.find(
    (i) => !i.done && /return/i.test(i.title) && /equipment|laptop|asset/i.test(i.title),
  );
  if (!list || !item) return;
  item.set({
    done: true,
    doneAt: new Date(),
    doneBy: actor(req),
    note: 'All company equipment returned',
  });
  if (list.items.every((i) => i.done))
    list.set({ status: 'complete', completedAt: new Date() });
  await list.save();
};

/** Repair finished, lost, found, or retired. */
export const changeStatus = async (
  req: Request,
  id: Id,
  input: { to: AssetStatus; note?: string | null; condition?: string },
) => {
  const a = await assetOr404(id);
  const allowed: Record<string, AssetStatus[]> = {
    in_stock: ['in_repair', 'lost', 'retired'],
    in_repair: ['in_stock', 'retired'],
    assigned: ['lost'],
    lost: ['in_stock', 'retired'],
    retired: [],
  };
  if (!allowed[a.status].includes(input.to))
    throw new AppError('That change isn’t possible from here');
  const before = {
    status: a.status,
    assignedTo: a.assignedTo ? String(a.assignedTo) : null,
  };
  const event =
    input.to === 'lost'
      ? 'lost'
      : input.to === 'retired'
        ? 'retired'
        : input.to === 'in_repair'
          ? 'repair'
          : a.status === 'lost'
            ? 'found'
            : 'repaired';
  const holder = a.assignedTo;
  a.history.push({
    event,
    staff: holder ?? undefined,
    note: input.note ?? undefined,
    condition: input.condition,
    by: actor(req),
    at: new Date(),
  });
  a.set({ status: input.to, ...(input.condition ? { condition: input.condition } : {}) });
  if (input.to !== 'assigned')
    a.set({ assignedTo: null, assignedAt: undefined, receivedAt: undefined });
  await a.save();
  await recordAudit(req, {
    action: `asset.${event}`,
    entity: { type: 'Asset', id: a._id, label: `${a.tag} ${a.name}` },
    before,
    after: { status: a.status, note: input.note ?? null },
  });
  return a;
};

/** What someone holds (for their page, the person page and offboarding). */
export const heldBy = (staffId: Id) =>
  Asset.find({ assignedTo: staffId, status: 'assigned' })
    .select(
      'tag name category make model serialNumber assignedAt receivedAt condition cost',
    )
    .sort({ assignedAt: 1 })
    .lean();
