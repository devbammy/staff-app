import type { RequestHandler } from 'express';
import mongoose from 'mongoose';
import Staff from '../models/Staff.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { recordAuditSafe } from '../services/auditService.js';
import {
  changePassword as changePasswordService,
  describeUser,
  endSession,
  requestPasswordReset,
  resetPassword as resetPasswordService,
  startSession,
  verifyCredentials,
  auditLogin,
} from '../services/authService.js';
import * as twoFactor from '../services/twoFactorService.js';

/**
 * POST /api/auth/login. One login for staff and admins. Sets the httpOnly
 * `session` cookie; the token is never in the body. [SEC-06][SEC-07]
 */
export const login: RequestHandler = async (req, res) => {
  try {
    const staff = await verifyCredentials(req.body.email, req.body.password);
    // Two-step sign-in: the password was right, now ask for a code [Phase 4]
    if (staff.twoFactorEnabled) {
      twoFactor.startChallenge(res, String(staff._id));
      return res.status(200).json({ success: true, twoFactorRequired: true });
    }
    await auditLogin(req, req.body.email, { staff });
    startSession(res, staff);
    res
      .status(200)
      .json({ success: true, message: `Welcome, ${staff.name}`, ...describeUser(staff) });
  } catch (error) {
    await auditLogin(req, req.body?.email, { error });
    respondWithError(res, error, 'Login');
  }
};

/** POST /api/auth/2fa/verify: the code after a correct password. */
export const verifyTwoFactor: RequestHandler = async (req, res) => {
  try {
    const staff = await twoFactor.completeChallenge(req, req.body.code);
    twoFactor.clearChallenge(res);
    await auditLogin(req, staff.email, { staff });
    startSession(res, staff);
    res
      .status(200)
      .json({ success: true, message: `Welcome, ${staff.name}`, ...describeUser(staff) });
  } catch (error) {
    respondWithError(res, error, 'Two-step sign-in');
  }
};

const handle =
  (
    label: string,
    fn: (
      req: Parameters<RequestHandler>[0],
      res: Parameters<RequestHandler>[1],
    ) => Promise<unknown>,
  ): RequestHandler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      respondWithError(res, error, label);
    }
  };

export const twoFactorStatus = handle('Two-step status', async (req, res) => {
  res.json({ success: true, ...(await twoFactor.status(req.staff!.id)) });
});
export const twoFactorSetup = handle('Two-step setup', async (req, res) => {
  res.json({ success: true, ...(await twoFactor.beginSetup(req)) });
});
export const twoFactorEnable = handle('Two-step enable', async (req, res) => {
  res.json({ success: true, recoveryCodes: await twoFactor.enable(req, req.body.code) });
});
export const twoFactorDisable = handle('Two-step disable', async (req, res) => {
  await twoFactor.disable(req, req.body.password, req.body.code);
  res.json({ success: true });
});
export const twoFactorRecovery = handle('Two-step recovery codes', async (req, res) => {
  res.json({
    success: true,
    recoveryCodes: await twoFactor.regenerateRecovery(req, req.body.code),
  });
});

/** POST /api/admin/staff/:id/2fa/reset (roles:manage) */
export const twoFactorAdminReset = handle('Two-step reset', async (req, res) => {
  const id = String(req.params.id);
  if (!mongoose.isValidObjectId(id)) throw new AppError('Staff not found', 404);
  await twoFactor.adminReset(req, id);
  res.json({ success: true });
});

/** GET /api/auth/me. Who is signed in (bootstraps the client session). */
export const me: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff!.id).populate('department', 'name');
    if (!staff) return res.status(401).json({ success: false, message: 'Not signed in' });
    res.status(200).json({ success: true, ...describeUser(staff) });
  } catch (error) {
    respondWithError(res, error, 'Get current user');
  }
};

/** POST /api/auth/logout. Works with or without a valid session. */
export const logout: RequestHandler = (_req, res) => {
  endSession(res);
  res.status(200).json({ success: true, message: 'Logged out successfully' });
};

/**
 * POST /api/auth/change-password. Also clears a forced change. Other
 * sessions are revoked; this one is re-issued so the user stays signed in.
 */
export const changePassword: RequestHandler = async (req, res) => {
  try {
    const staff = await changePasswordService(
      req.staff!.id,
      req.body.currentPassword,
      req.body.newPassword,
    );
    await recordAuditSafe(req, {
      action: 'auth.password_changed',
      entity: { type: 'Staff', id: staff._id, label: staff.email },
    });
    startSession(res, staff);
    res
      .status(200)
      .json({ success: true, message: 'Password changed', ...describeUser(staff) });
  } catch (error) {
    respondWithError(res, error, 'Change password');
  }
};

/** POST /api/auth/forgot-password. Same response whether or not the email exists. */
export const forgotPassword: RequestHandler = async (req, res) => {
  try {
    await requestPasswordReset(req.body.email);
    res.status(200).json({
      success: true,
      message: 'If that email belongs to an account, a reset link has been sent.',
    });
  } catch (error) {
    respondWithError(res, error, 'Forgot password');
  }
};

/** POST /api/auth/reset-password */
export const resetPassword: RequestHandler = async (req, res) => {
  try {
    const staff = await resetPasswordService(req.body.token, req.body.newPassword);
    await recordAuditSafe(
      req,
      {
        action: 'auth.password_reset',
        entity: { type: 'Staff', id: staff._id, label: staff.email },
      },
      { actor: { type: 'staff', id: staff._id, email: staff.email } },
    );
    res
      .status(200)
      .json({ success: true, message: 'Password updated. You can now sign in.' });
  } catch (error) {
    respondWithError(res, error, 'Reset password');
  }
};
