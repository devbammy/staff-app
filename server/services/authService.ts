import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response } from 'express';
import Staff, { type StaffDocument, toPublicStaff } from '../models/Staff.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { permissionsFor } from '../lib/permissions.js';
import { sendEmail } from '../lib/email.js';
import { recordAuditSafe, SYSTEM_ACTOR } from './auditService.js';

/** Record a sign-in attempt (success or failure) in the audit log. */
export const auditLogin = async (
  req: Request,
  attemptedEmail: unknown,
  outcome: { staff: StaffDocument } | { error: unknown },
): Promise<void> => {
  if ('staff' in outcome) {
    const s = outcome.staff;
    await recordAuditSafe(
      req,
      { action: 'auth.login', entity: { type: 'Staff', id: s._id, label: s.email } },
      {
        actor: {
          type: s.adminRole ? 'admin' : 'staff',
          id: s._id,
          email: s.email,
          name: s.name,
        },
      },
    );
    return;
  }
  const status = (outcome.error as { status?: number })?.status;
  if (status !== 401 && status !== 403 && status !== 423) return;
  const email = typeof attemptedEmail === 'string' ? attemptedEmail.trim() : undefined;
  await recordAuditSafe(
    req,
    {
      action: 'auth.login_failed',
      entity: { type: 'Staff', label: email },
      meta: { status },
    },
    { actor: { type: 'staff', email } },
  );
};
import { getClearCookieOptions, getCookieOptions } from '../utils/cookieUtils.js';

export const SESSION_COOKIE = 'session';
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;
const RESET_TOKEN_MINUTES = 60;

// One message for every credential failure so accounts can't be enumerated
const INVALID = 'Invalid email or password';

/**
 * Check credentials with account lockout: after MAX_FAILED_LOGINS failures
 * the account is locked for LOCKOUT_MINUTES. Used by every login endpoint.
 */
export const verifyCredentials = async (
  email: unknown,
  password: unknown,
): Promise<StaffDocument> => {
  // Reject operator objects like { "$gt": "" } (NoSQL injection)
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw new AppError('Email and password required', 400);
  }

  const staff = await Staff.findOne({ email: email.trim() });
  if (!staff) throw new AppError(INVALID, 401);

  if (staff.lockedUntil && staff.lockedUntil > new Date()) {
    const minutes = Math.ceil((staff.lockedUntil.getTime() - Date.now()) / 60000);
    throw new AppError(
      `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      423,
    );
  }

  if (!(await staff.matchPassword(password))) {
    const attempts = (staff.failedLoginAttempts || 0) + 1;
    const update: Record<string, unknown> = { failedLoginAttempts: attempts };
    if (attempts >= MAX_FAILED_LOGINS) {
      update.lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60000);
      update.failedLoginAttempts = 0;
    }
    await Staff.updateOne({ _id: staff._id }, { $set: update });
    if (update.lockedUntil) {
      await recordAuditSafe(
        null,
        {
          action: 'auth.lockout',
          entity: { type: 'Staff', id: staff._id, label: staff.email },
          meta: { minutes: LOCKOUT_MINUTES },
        },
        { actor: SYSTEM_ACTOR },
      );
    }
    throw new AppError(INVALID, 401);
  }

  if (staff.status === 'terminated') {
    throw new AppError('This account has been deactivated. Contact HR.', 403);
  }

  if (staff.failedLoginAttempts || staff.lockedUntil) {
    await Staff.updateOne(
      { _id: staff._id },
      { $set: { failedLoginAttempts: 0 }, $unset: { lockedUntil: 1 } },
    );
  }
  return staff;
};

export const signSession = (staffId: string): string =>
  jwt.sign({ sub: staffId, typ: 'session' }, env.jwtSecret, { expiresIn: '1d' });

/** Set the httpOnly session cookie. Tokens are never put in response bodies. */
export const startSession = (res: Response, staff: StaffDocument): void => {
  res.cookie(SESSION_COOKIE, signSession(String(staff._id)), getCookieOptions());
};

export const endSession = (res: Response): void => {
  const opts = getClearCookieOptions();
  // Also clear cookies from the pre-2B login endpoints, if a browser still has them
  res.clearCookie(SESSION_COOKIE, opts);
  res.clearCookie('staffToken', opts);
  res.clearCookie('adminToken', opts);
};

/** What the client gets about the signed-in user. */
export const describeUser = (staff: StaffDocument) => ({
  user: toPublicStaff(staff),
  permissions: permissionsFor(staff.adminRole),
  isAdmin: Boolean(staff.adminRole),
  isTeamLead: staff.role === 'manager',
  mustChangePassword: Boolean(staff.mustChangePassword),
  twoFactorEnabled: Boolean(staff.twoFactorEnabled),
});

/** True if a token issued at `iatSeconds` predates the last password change. */
export const issuedBeforePasswordChange = (
  staff: { passwordChangedAt?: Date | null },
  iatSeconds: number | undefined,
): boolean =>
  Boolean(
    staff.passwordChangedAt &&
    iatSeconds !== undefined &&
    iatSeconds * 1000 < staff.passwordChangedAt.getTime(),
  );

export const changePassword = async (
  staffId: string,
  currentPassword: string,
  newPassword: string,
): Promise<StaffDocument> => {
  const staff = await Staff.findById(staffId);
  if (!staff) throw new AppError('Account not found', 404);
  if (!(await staff.matchPassword(currentPassword))) {
    throw new AppError('Current password is incorrect');
  }
  if (await staff.matchPassword(newPassword)) {
    throw new AppError('New password must be different from the current one');
  }
  staff.password = newPassword; // hashed + passwordChangedAt set by the hook
  staff.mustChangePassword = false;
  await staff.save();
  return staff;
};

const hashToken = (token: string) =>
  crypto.createHash('sha256').update(token).digest('hex');

/**
 * A one-time link to set a password (stored hashed; a new link replaces
 * the old one). Used for resets and for new hires' invitations [3.6].
 */
export const issuePasswordLink = async (staffId: unknown, minutes: number) => {
  const token = crypto.randomBytes(32).toString('hex');
  await Staff.updateOne(
    { _id: staffId },
    {
      $set: {
        passwordResetTokenHash: hashToken(token),
        passwordResetExpires: new Date(Date.now() + minutes * 60000),
      },
    },
  );
  const appUrl = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
  return `${appUrl}/reset-password?token=${token}`;
};

/**
 * Email a one-hour reset link. Always resolves the same way whether or not
 * the email exists, so the endpoint can't be used to discover accounts.
 */
export const requestPasswordReset = async (email: string): Promise<void> => {
  const staff = await Staff.findOne({
    email: email.trim(),
    status: { $ne: 'terminated' },
  });
  if (!staff) return;

  const link = await issuePasswordLink(staff._id, RESET_TOKEN_MINUTES);
  await sendEmail({
    to: staff.email,
    subject: 'Reset your StarTech Staff password',
    text: `Hi ${staff.name},\n\nUse this link to set a new password. It expires in ${RESET_TOKEN_MINUTES} minutes:\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
  });
};

export const resetPassword = async (
  token: string,
  newPassword: string,
): Promise<StaffDocument> => {
  const staff = await Staff.findOne({
    passwordResetTokenHash: hashToken(token),
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpires');
  if (!staff) throw new AppError('This reset link is invalid or has expired');

  staff.password = newPassword;
  staff.mustChangePassword = false;
  staff.failedLoginAttempts = 0;
  staff.set('lockedUntil', undefined);
  staff.set('passwordResetTokenHash', undefined);
  staff.set('passwordResetExpires', undefined);
  await staff.save();
  return staff;
};

/**
 * First boot: turn the env-configured admin (ADMIN_EMAIL / ADMIN_PASSWORD)
 * into a real super_admin account, so admin login no longer compares
 * plaintext env values. Idempotent. Same credentials keep working. [SEC-06]
 */
export const ensureBootstrapAdmin = async (): Promise<
  'created' | 'promoted' | 'exists' | 'skipped'
> => {
  if (await Staff.exists({ adminRole: 'super_admin' })) return 'exists';

  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return 'skipped';

  const existing = await Staff.findOne({ email });
  if (existing) {
    existing.adminRole = 'super_admin';
    await existing.save();
    return 'promoted';
  }

  await Staff.create({
    name: 'System Administrator',
    email,
    password,
    role: 'admin', // legacy system role: excluded from attendance jobs
    adminRole: 'super_admin',
    mustChangePassword: true,
  });
  return 'created';
};
