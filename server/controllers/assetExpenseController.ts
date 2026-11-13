import type { Request, RequestHandler, Response } from 'express';
import Asset from '../models/Asset.js';
import ExpenseClaim from '../models/ExpenseClaim.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { toCsv } from '../lib/csv.js';
import { hasPermission } from '../lib/permissions.js';
import { signedDownloadUrl } from '../lib/storage.js';
import * as assets from '../services/assetService.js';
import * as exp from '../services/expenseService.js';
import { nextOpenMonth } from '../services/payrollRunService.js';

/** Assets and expenses [3.8]. */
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

// ===================== assets =====================

export const myAssets = handle('My assets', async (req, res) => {
  ok(res, { assets: await assets.heldBy(req.staff!.id) });
});

export const confirmReceived = handle('Confirm received', async (req, res) => {
  ok(res, { asset: await assets.confirmReceived(req, id(req)) });
});

const listFilter = (q: Record<string, unknown>) => {
  const filter: Record<string, unknown> = {};
  if (typeof q.status === 'string' && q.status !== 'all') filter.status = q.status;
  if (typeof q.category === 'string' && q.category) filter.category = q.category;
  if (typeof q.assignedTo === 'string' && q.assignedTo) filter.assignedTo = q.assignedTo;
  if (typeof q.q === 'string' && q.q.trim()) {
    const rx = new RegExp(q.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { tag: rx },
      { name: rx },
      { serialNumber: rx },
      { make: rx },
      { model: rx },
    ];
  }
  return filter;
};

export const listAssets = handle('Assets', async (req, res) => {
  const filter = listFilter(req.query as Record<string, unknown>);
  const [list, byStatus] = await Promise.all([
    Asset.find(filter)
      .select('-history')
      .populate('assignedTo', 'name')
      .sort({ tag: 1 })
      .limit(1000)
      .lean(),
    Asset.aggregate<{ _id: string; n: number; cost: number }>([
      {
        $group: {
          _id: '$status',
          n: { $sum: 1 },
          cost: { $sum: { $ifNull: ['$cost', 0] } },
        },
      },
    ]),
  ]);
  ok(res, {
    assets: list,
    summary: Object.fromEntries(
      byStatus.map((s) => [s._id, { count: s.n, cost: s.cost }]),
    ),
    // Assigned but not confirmed by the person
    unconfirmed: await Asset.countDocuments({ status: 'assigned', receivedAt: null }),
  });
});

export const exportAssets = handle('Export assets', async (req, res) => {
  const list = await Asset.find(listFilter(req.query as Record<string, unknown>))
    .populate('assignedTo', 'name')
    .sort({ tag: 1 })
    .lean();
  const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
  const csv = toCsv([
    [
      'Tag',
      'Name',
      'Category',
      'Make',
      'Model',
      'Serial',
      'Status',
      'Condition',
      'Assigned to',
      'Since',
      'Purchased',
      'Cost (NGN)',
      'Warranty until',
      'Location',
    ],
    ...list.map((a) => [
      a.tag,
      a.name,
      a.category,
      a.make,
      a.model,
      a.serialNumber,
      a.status,
      a.condition,
      (a.assignedTo as { name?: string } | null)?.name ?? '',
      day(a.assignedAt),
      day(a.purchaseDate),
      a.cost ?? '',
      day(a.warrantyUntil),
      a.location,
    ]),
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="asset-register.csv"');
  res.send(csv);
});

export const nextTag = handle('Next tag', async (req, res) => {
  ok(res, { tag: await assets.nextTag(String(req.query.category ?? 'other')) });
});

export const getAsset = handle('Asset', async (req, res) => {
  const a = await assets.assetOr404(id(req));
  await a.populate([
    { path: 'assignedTo', select: 'name jobTitle' },
    { path: 'history.staff', select: 'name' },
  ]);
  ok(res, { asset: a });
});

export const createAsset = handle('Add asset', async (req, res) => {
  ok(res, { asset: await assets.createAsset(req, req.body) }, 201);
});
export const updateAsset = handle('Update asset', async (req, res) => {
  ok(res, { asset: await assets.updateAsset(req, id(req), req.body) });
});
export const assignAsset = handle('Assign asset', async (req, res) => {
  ok(res, {
    asset: await assets.assignAsset(req, id(req), req.body.staff, req.body.note),
  });
});
export const returnAsset = handle('Return asset', async (req, res) => {
  ok(res, { asset: await assets.returnAsset(req, id(req), req.body) });
});
export const assetStatus = handle('Change asset status', async (req, res) => {
  ok(res, { asset: await assets.changeStatus(req, id(req), req.body) });
});

/** What a person holds: HR (assets/people), or the person themselves. */
export const assetsOf = handle('Assets held', async (req, res) => {
  const staffId = String(req.params.staffId);
  const role = req.staff!.adminRole;
  const allowed =
    staffId === req.staff!.id ||
    hasPermission(role, 'assets:manage') ||
    hasPermission(role, 'staff:read') ||
    hasPermission(role, 'recruitment:manage');
  if (!allowed) throw new AppError('Not allowed', 403);
  ok(res, { assets: await assets.heldBy(staffId) });
});

// ===================== expenses =====================

export const myClaims = handle('My claims', async (req, res) => {
  const list = await ExpenseClaim.find({ staff: req.staff!.id })
    .select('-lines.receipt.publicId')
    .sort({ createdAt: -1 })
    .lean();
  ok(res, { claims: list });
});

export const createClaim = handle('New claim', async (req, res) => {
  ok(res, { claim: await exp.createClaim(req, req.body.title) }, 201);
});

const present = (c: InstanceType<typeof ExpenseClaim>) => {
  const o = c.toObject() as unknown as Record<string, unknown> & {
    lines: Array<Record<string, unknown> & { receipt?: Record<string, unknown> | null }>;
  };
  return {
    ...o,
    lines: o.lines.map((l) => ({
      ...l,
      receipt: l.receipt
        ? { originalName: l.receipt.originalName, bytes: l.receipt.bytes }
        : null,
    })),
  };
};

export const getClaim = handle('Claim', async (req, res) => {
  const c = await exp.claimOr404(id(req));
  if (!exp.canSee(req, c)) throw new AppError('Claim not found', 404);
  await c.populate([
    { path: 'staff', select: 'name jobTitle department' },
    { path: 'manager', select: 'name' },
  ]);
  const staffId = String((c.staff as unknown as { _id: unknown })._id);
  const canDecide =
    c.status === 'pending' &&
    staffId !== req.staff!.id &&
    (exp.isFinance(req) ||
      (c.stage === 'manager' &&
        String((c.manager as unknown as { _id?: unknown })?._id) === req.staff!.id));
  ok(res, {
    claim: present(c),
    canDecide,
    isFinance: exp.isFinance(req),
    nextMonth: canDecide && exp.isFinance(req) ? await nextOpenMonth() : null,
  });
});

export const renameClaim = handle('Rename claim', async (req, res) => {
  ok(res, { claim: present(await exp.renameClaim(req, id(req), req.body.title)) });
});
export const addLine = handle('Add expense', async (req, res) => {
  ok(res, { claim: present(await exp.addLine(req, id(req), req.body, req.file)) });
});
export const removeLine = handle('Remove expense', async (req, res) => {
  ok(res, {
    claim: present(await exp.removeLine(req, id(req), String(req.params.lineId))),
  });
});
export const submitClaim = handle('Send claim', async (req, res) => {
  ok(res, { claim: present(await exp.submitClaim(req, id(req))) });
});
export const cancelClaim = handle('Cancel claim', async (req, res) => {
  ok(res, { claim: present(await exp.cancelClaim(req, id(req))) });
});
export const decideClaim = handle('Decide claim', async (req, res) => {
  ok(res, { claim: present(await exp.decideClaim(req, id(req), req.body)) });
});

export const receipt = handle('Receipt', async (req, res) => {
  const c = await exp.claimOr404(id(req));
  if (!exp.canSee(req, c)) throw new AppError('Claim not found', 404);
  const line = c.lines.id(String(req.params.lineId));
  if (!line?.receipt) throw new AppError('No receipt', 404);
  ok(res, { url: signedDownloadUrl(line.receipt) });
});

/** Team leads: claims waiting for them, and ones they've dealt with. */
export const teamClaims = handle('Team claims', async (req, res) => {
  const list = await ExpenseClaim.find({
    manager: req.staff!.id,
    status: { $ne: 'draft' },
  })
    .select('staff title total status stage submittedAt payMonth')
    .populate('staff', 'name')
    .sort({ submittedAt: -1 })
    .limit(200)
    .lean();
  ok(res, { claims: list });
});

/** Finance and HR: everything, with filters and totals. */
export const allClaims = handle('Claims', async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const filter: Record<string, unknown> = { status: { $ne: 'draft' } };
  if (q.status === 'finance')
    Object.assign(filter, { status: 'pending', stage: 'finance' });
  else if (q.status && q.status !== 'all') filter.status = q.status;
  if (q.month) filter.payMonth = q.month;
  const [list, totals] = await Promise.all([
    ExpenseClaim.find(filter)
      .select('staff title total status stage submittedAt payMonth paidAt manager')
      .populate('staff', 'name')
      .populate('manager', 'name')
      .sort({ submittedAt: -1 })
      .limit(500)
      .lean(),
    ExpenseClaim.aggregate<{ _id: string; n: number; total: number }>([
      { $match: { status: { $in: ['pending', 'approved', 'paid'] } } },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ['$status', 'pending'] },
              { $concat: ['pending_', '$stage'] },
              '$status',
            ],
          },
          n: { $sum: 1 },
          total: { $sum: '$total' },
        },
      },
    ]),
  ]);
  ok(res, {
    claims: list,
    totals: Object.fromEntries(
      totals.map((t) => [t._id, { count: t.n, total: t.total }]),
    ),
    canDecide: exp.isFinance(req),
  });
});
