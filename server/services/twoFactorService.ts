import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import Staff from '../models/Staff.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { decryptValue, encryptValue } from '../lib/crypto.js';
import { newSecret, otpauthUri, verifyCode } from '../lib/totp.js';
import { getClearCookieOptions, getCookieOptions } from '../utils/cookieUtils.js';
import { recordAudit, recordAuditSafe } from './auditService.js';
import { LOCKOUT_MINUTES, MAX_FAILED_LOGINS } from './authService.js';
import type { Id } from '../types/common.js';

/**
 * Two-factor sign-in with an authenticator app [Phase 4].
 *
 * - Setup: a secret is generated (stored encrypted as "pending"), shown as
 *   a QR code; entering a correct code turns 2FA on and returns 10
 *   recovery codes once (stored as hashes).
 * - Sign-in: after the password, a 5-minute httpOnly challenge cookie
 *   replaces the session until a code (or a recovery code) is entered.
 *   Wrong codes count towards the normal lockout.
 * - A super admin can reset someone's 2FA (lost phone); audited.
 */
export const CHALLENGE_COOKIE = 'two_factor';
const CHALLENGE_MINUTES = 5;
const RECOVERY_CODES = 10;

const hash = (s: string) =>
  crypto.createHash('sha256').update(s.replace(/[\s-]/g, '').toUpperCase()).digest('hex');
const enc = (secret: string) => encryptValue(secret).enc;
const dec = (stored?: string | null) => (stored ? decryptValue({ enc: stored }) : null);

const withSecrets = (id: Id) =>
  Staff.findById(id).select(
    '+twoFactor.secret +twoFactor.pendingSecret +twoFactor.recoveryHashes +twoFactor.lastStep',
  );

const newRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODES }, () => {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 chars
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });

export const status = async (staffId: Id) => {
  const s = await Staff.findById(staffId)
    .select('twoFactorEnabled twoFactor.enabledAt +twoFactor.recoveryHashes')
    .lean();
  return {
    enabled: Boolean(s?.twoFactorEnabled),
    enabledAt: s?.twoFactor?.enabledAt ?? null,
    recoveryCodesLeft: s?.twoFactor?.recoveryHashes?.length ?? 0,
  };
};

/** Start (or restart) setup: a new pending secret. */
export const beginSetup = async (req: Request) => {
  const s = await withSecrets(req.staff!.id);
  if (!s) throw new AppError('Account not found', 404);
  if (s.twoFactorEnabled)
    throw new AppError(
      'Two-step sign-in is already on. Turn it off first to set it up again.',
    );
  const secret = newSecret();
  s.set('twoFactor.pendingSecret', enc(secret));
  await s.save();
  return { secret, uri: otpauthUri(secret, s.email) };
};

/** Confirm with a code from the app: 2FA is on. Returns recovery codes once. */
export const enable = async (req: Request, code: string) => {
  const s = await withSecrets(req.staff!.id);
  if (!s) throw new AppError('Account not found', 404);
  const pending = dec(s.twoFactor?.pendingSecret);
  if (!pending) throw new AppError('Start setup first');
  const step = verifyCode(pending, code);
  if (step == null)
    throw new AppError(
      'That code isn’t right. Check the time on your phone and try again.',
    );
  const codes = newRecoveryCodes();
  s.set({
    twoFactorEnabled: true,
    'twoFactor.secret': enc(pending),
    'twoFactor.pendingSecret': undefined,
    'twoFactor.recoveryHashes': codes.map(hash),
    'twoFactor.lastStep': step,
    'twoFactor.enabledAt': new Date(),
  });
  await s.save();
  await recordAudit(req, {
    action: 'auth.2fa_enable',
    entity: { type: 'Staff', id: s._id, label: s.email },
  });
  return codes;
};

const checkSecondFactor = async (
  s: Awaited<ReturnType<typeof withSecrets>>,
  code: string,
) => {
  if (!s) return false;
  const clean = code.trim();
  // Six digits: an app code
  if (/^\d{6}$/.test(clean.replace(/\s/g, ''))) {
    const secret = dec(s.twoFactor?.secret);
    if (!secret) return false;
    const step = verifyCode(secret, clean, { lastUsedStep: s.twoFactor?.lastStep ?? -1 });
    if (step == null) return false;
    s.set('twoFactor.lastStep', step);
    return true;
  }
  // Otherwise a recovery code (single use)
  const hashes = s.twoFactor?.recoveryHashes ?? [];
  const h = hash(clean);
  if (!hashes.includes(h)) return false;
  s.set(
    'twoFactor.recoveryHashes',
    hashes.filter((x) => x !== h),
  );
  return 'recovery' as const;
};

/** Turn off: needs the password and a current code. */
export const disable = async (req: Request, password: string, code: string) => {
  const s = await withSecrets(req.staff!.id);
  if (!s || !s.twoFactorEnabled) throw new AppError('Two-step sign-in isn’t on');
  if (!(await s.matchPassword(password))) throw new AppError('Your password isn’t right');
  if (!(await checkSecondFactor(s, code))) throw new AppError('That code isn’t right');
  s.set({ twoFactorEnabled: false, twoFactor: { enabledAt: undefined } });
  await s.save();
  await recordAudit(req, {
    action: 'auth.2fa_disable',
    entity: { type: 'Staff', id: s._id, label: s.email },
  });
};

/** New recovery codes (the old ones stop working). Needs a current code. */
export const regenerateRecovery = async (req: Request, code: string) => {
  const s = await withSecrets(req.staff!.id);
  if (!s || !s.twoFactorEnabled) throw new AppError('Two-step sign-in isn’t on');
  if ((await checkSecondFactor(s, code)) !== true)
    throw new AppError('Enter a code from your app');
  const codes = newRecoveryCodes();
  s.set('twoFactor.recoveryHashes', codes.map(hash));
  await s.save();
  await recordAudit(req, {
    action: 'auth.2fa_recovery_regenerate',
    entity: { type: 'Staff', id: s._id, label: s.email },
  });
  return codes;
};

/** Super admin: someone lost their phone. They set it up again next time. */
export const adminReset = async (req: Request, staffId: Id) => {
  const s = await withSecrets(staffId);
  if (!s) throw new AppError('Staff not found', 404);
  if (!s.twoFactorEnabled) throw new AppError('Two-step sign-in isn’t on for them');
  s.set({ twoFactorEnabled: false, twoFactor: { enabledAt: undefined } });
  await s.save();
  await recordAudit(req, {
    action: 'auth.2fa_reset',
    entity: { type: 'Staff', id: s._id, label: s.email },
  });
};

// ---------- the sign-in challenge ----------

export const startChallenge = (res: Response, staffId: string) => {
  const token = jwt.sign({ sub: staffId, typ: '2fa' }, env.jwtSecret, {
    expiresIn: `${CHALLENGE_MINUTES}m`,
  });
  res.cookie(CHALLENGE_COOKIE, token, {
    ...getCookieOptions(),
    maxAge: CHALLENGE_MINUTES * 60 * 1000,
  });
};

export const clearChallenge = (res: Response) =>
  res.clearCookie(CHALLENGE_COOKIE, getClearCookieOptions());

/**
 * Finish signing in with a code. Wrong codes count towards the same
 * lockout as wrong passwords. Returns the account on success.
 */
export const completeChallenge = async (req: Request, code: string) => {
  const token: string | undefined = req.cookies?.[CHALLENGE_COOKIE];
  let sub: string | null = null;
  try {
    const payload = token ? jwt.verify(token, env.jwtSecret) : null;
    if (payload && typeof payload !== 'string' && payload.typ === '2fa' && payload.sub)
      sub = payload.sub;
  } catch {
    sub = null;
  }
  if (!sub) throw new AppError('Your sign-in timed out. Enter your password again.', 401);
  const s = await withSecrets(sub);
  if (!s || s.status === 'terminated' || !s.twoFactorEnabled) {
    throw new AppError('Your sign-in timed out. Enter your password again.', 401);
  }
  if (s.lockedUntil && s.lockedUntil > new Date()) {
    throw new AppError('Too many failed attempts. Try again later.', 423);
  }
  const ok = await checkSecondFactor(s, code);
  if (!ok) {
    const attempts = (s.failedLoginAttempts || 0) + 1;
    const lock = attempts >= MAX_FAILED_LOGINS;
    await Staff.updateOne(
      { _id: s._id },
      lock
        ? {
            $set: {
              failedLoginAttempts: 0,
              lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60000),
            },
          }
        : { $set: { failedLoginAttempts: attempts } },
    );
    if (lock) {
      await recordAuditSafe(null, {
        action: 'auth.lockout',
        entity: { type: 'Staff', id: s._id, label: s.email },
        meta: { minutes: LOCKOUT_MINUTES, stage: '2fa' },
      });
    }
    throw new AppError('That code isn’t right', 401);
  }
  s.set({ failedLoginAttempts: 0 });
  await s.save();
  if (ok === 'recovery') {
    await recordAuditSafe(null, {
      action: 'auth.2fa_recovery_used',
      entity: { type: 'Staff', id: s._id, label: s.email },
      meta: { left: s.twoFactor?.recoveryHashes?.length ?? 0 },
    });
  }
  return s;
};
