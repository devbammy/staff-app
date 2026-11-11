import type { RequestHandler } from 'express';
import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import { respondWithError } from '../lib/errors.js';
import { pageMeta, parsePagination } from '../lib/pagination.js';
import { parseWorkDate, workDateBounds } from '../lib/time.js';

const isId = (v: unknown): v is string =>
  typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);

/**
 * GET /api/admin/audit-logs (audit:read)
 * Filters: action (exact, or prefix with a trailing '.', e.g. 'payroll.'),
 * actorId, entityType, entityId, from/to (YYYY-MM-DD, Lagos days).
 * Always paginated: ?page=&limit= (max 100), newest first.
 */
export const listAuditLogs: RequestHandler = async (req, res) => {
  try {
    const { action, actorId, entityType, entityId, from, to } = req.query;
    const filter: Record<string, unknown> = {};

    if (typeof action === 'string' && action) {
      filter.action = action.endsWith('.')
        ? { $regex: `^${action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` }
        : action;
    }
    if (isId(actorId)) filter['actor.id'] = actorId;
    if (typeof entityType === 'string' && entityType) filter['entity.type'] = entityType;
    if (isId(entityId)) filter['entity.id'] = entityId;

    const created: Record<string, Date> = {};
    const fromDay = parseWorkDate(from);
    const toDay = parseWorkDate(to);
    // Work dates are UTC midnight of the Lagos day; shift to real instants
    if (fromDay) created.$gte = new Date(fromDay.getTime() - 60 * 60 * 1000);
    if (toDay)
      created.$lte = new Date(workDateBounds(toDay).end.getTime() - 60 * 60 * 1000);
    if (Object.keys(created).length) filter.createdAt = created;

    const pagination = parsePagination(req.query as Record<string, unknown>, {
      defaultLimit: 50,
    });
    const [entries, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.status(200).json({ success: true, entries, meta: pageMeta(total, pagination) });
  } catch (error) {
    respondWithError(res, error, 'List audit logs');
  }
};
