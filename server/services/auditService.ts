import { logger } from '../lib/logger.js';
import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import type { Id } from '../types/common.js';

/** Fields that must never be written to the audit log. */
const REDACTED_FIELDS = new Set([
  'password',
  'passwordResetTokenHash',
  'passwordResetExpires',
  'failedLoginAttempts',
  'lockedUntil',
  '__v',
  'updatedAt',
]);

export interface Actor {
  type: 'admin' | 'staff' | 'system';
  id?: Id;
  email?: string;
  name?: string;
}

export const SYSTEM_ACTOR: Actor = { type: 'system', name: 'System job' };

/** Who did it, from the authenticated request. */
export const actorFrom = (req: Request | null | undefined): Actor => {
  if (!req) return SYSTEM_ACTOR;
  if (req.admin) {
    return {
      type: 'admin',
      id: req.admin.id,
      email: req.admin.email,
      name: req.staff?.name,
    };
  }
  if (req.staff) return { type: 'staff', id: req.staff.id, name: req.staff.name };
  return SYSTEM_ACTOR;
};

type Plain = Record<string, unknown>;

const toPlain = (value: unknown): Plain => {
  if (!value || typeof value !== 'object') return {};
  const v = value as { toObject?: () => Plain };
  return typeof v.toObject === 'function' ? v.toObject() : (value as Plain);
};

const normalize = (v: unknown): unknown =>
  v && typeof v === 'object' && 'toHexString' in (v as object) ? String(v) : v;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

/**
 * Only the fields that differ between two versions, with secrets redacted.
 * Pass `null` for `before` on creation or for `after` on removal.
 */
export const diff = (
  before: unknown,
  after: unknown,
): { before: Plain | null; after: Plain | null } => {
  const b = toPlain(before);
  const a = toPlain(after);
  const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
  const outBefore: Plain = {};
  const outAfter: Plain = {};
  for (const key of keys) {
    if (REDACTED_FIELDS.has(key) || key === '_id' || key === 'createdAt') continue;
    if (!same(b[key], a[key])) {
      if (key in b) outBefore[key] = normalize(b[key]);
      if (key in a) outAfter[key] = normalize(a[key]);
    }
  }
  // A changed password is recorded as a fact, never as a value
  if (b.password !== undefined && a.password !== undefined && b.password !== a.password) {
    outAfter.passwordChanged = true;
  }
  return {
    before: before ? outBefore : null,
    after: after ? outAfter : null,
  };
};

export interface AuditEntry {
  action: string;
  entity: { type: string; id?: Id; label?: string };
  before?: unknown;
  after?: unknown;
  meta?: Record<string, unknown>;
}

/**
 * Append an audit entry. Pass `session` when the change runs in a
 * transaction so the record commits (or rolls back) with it.
 */
export const recordAudit = async (
  req: Request | null,
  entry: AuditEntry,
  { session = null, actor }: { session?: ClientSession | null; actor?: Actor } = {},
): Promise<void> => {
  const changes =
    entry.before !== undefined || entry.after !== undefined
      ? diff(entry.before ?? null, entry.after ?? null)
      : { before: undefined, after: undefined };

  await AuditLog.create(
    [
      {
        action: entry.action,
        actor: actor ?? actorFrom(req),
        entity: entry.entity,
        before: changes.before ?? undefined,
        after: changes.after ?? undefined,
        meta: entry.meta,
        ip: req?.ip,
        userAgent: req?.get?.('user-agent'),
      },
    ],
    { session },
  );
};

/** Best-effort variant for non-transactional events (e.g. logins). */
export const recordAuditSafe = async (
  ...args: Parameters<typeof recordAudit>
): Promise<void> => {
  try {
    await recordAudit(...args);
  } catch (error) {
    logger.error({ err: error }, 'Audit log write failed');
  }
};
