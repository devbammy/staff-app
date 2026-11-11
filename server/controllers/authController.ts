import type { RequestHandler } from 'express';
import Staff from '../models/Staff.js';
import { respondWithError } from '../lib/errors.js';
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

/**
 * POST /api/auth/login. One login for staff and admins. Sets the httpOnly
 * `session` cookie; the token is never in the body. [SEC-06][SEC-07]
 */
export const login: RequestHandler = async (req, res) => {
  try {
    const staff = await verifyCredentials(req.body.email, req.body.password);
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
