import type { Request, RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import Staff from '../models/Staff.js';
import { env } from '../config/env.js';
import { type Permission, permissionsFor } from '../lib/permissions.js';
import { issuedBeforePasswordChange, SESSION_COOKIE } from '../services/authService.js';
import type { AuthStaff } from '../types/express.js';
import { getSettings } from '../services/settingsService.js';

/**
 * Authentication: one httpOnly `session` cookie issued by /api/auth/login.
 * The pre-2B staffToken/adminToken cookies, Bearer header and token-in-body
 * logins were removed with the old UI. [SEC-07]
 */
const verifySession = (token: string): JwtPayload | null => {
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    if (typeof decoded === 'string' || decoded.typ !== 'session' || !decoded.sub)
      return null;
    return decoded;
  } catch {
    return null;
  }
};

type Resolved =
  | {
      ok: true;
      staff: AuthStaff;
      email: string;
      mustChangePassword: boolean;
      twoFactorEnabled: boolean;
    }
  | { ok: false; status: number; message: string };

/** Load the signed-in account from the current DB row (never trust the token's claims). */
const resolveStaff = async (req: Request): Promise<Resolved> => {
  const token: string | undefined = req.cookies?.[SESSION_COOKIE];
  if (!token) return { ok: false, status: 401, message: 'Not signed in' };

  const payload = verifySession(token);
  if (!payload)
    return { ok: false, status: 401, message: 'Your session has ended. Sign in again.' };

  const staff = await Staff.findById(payload.sub).select(
    'name email role department status adminRole passwordChangedAt mustChangePassword twoFactorEnabled',
  );
  if (
    !staff ||
    staff.status === 'terminated' ||
    issuedBeforePasswordChange(staff, payload.iat)
  ) {
    return { ok: false, status: 401, message: 'Your session has ended. Sign in again.' };
  }

  return {
    ok: true,
    email: staff.email,
    mustChangePassword: Boolean(staff.mustChangePassword),
    twoFactorEnabled: Boolean(staff.twoFactorEnabled),
    staff: {
      id: String(staff._id),
      role: staff.role,
      name: staff.name,
      department: staff.department ?? null,
      adminRole: staff.adminRole ?? null,
    },
  };
};

const TWO_FACTOR_SETUP_REQUIRED = {
  success: false,
  code: 'TWO_FACTOR_SETUP_REQUIRED',
  message: 'Turn on two-step sign-in to use admin pages.',
};

const PASSWORD_CHANGE_REQUIRED = {
  success: false,
  code: 'PASSWORD_CHANGE_REQUIRED',
  message: 'You must change your password before continuing.',
};

/**
 * Any signed-in account. Authorizes against the *current* DB row, so role
 * changes apply immediately. [SEC-14]
 * `allowPendingPasswordChange` is for the auth endpoints themselves.
 */
export const authenticate =
  ({ allowPendingPasswordChange = false } = {}): RequestHandler =>
  async (req, res, next) => {
    const r = await resolveStaff(req);
    if (r.ok === false) {
      return res.status(r.status).json({ success: false, message: r.message });
    }
    if (!allowPendingPasswordChange && r.mustChangePassword) {
      return res.status(403).json(PASSWORD_CHANGE_REQUIRED);
    }
    req.staff = r.staff;
    req.authVia = 'session';
    next();
  };

/**
 * Admin-panel access requiring every listed permission (none listed = any
 * admin role).
 */
export const authorize =
  (...required: Permission[]): RequestHandler =>
  async (req, res, next) => {
    const r = await resolveStaff(req);
    if (r.ok === false) {
      return res
        .status(401)
        .json({ success: false, message: 'Not authorized - Admin sign-in required' });
    }
    if (!r.staff.adminRole) {
      return res
        .status(403)
        .json({ success: false, message: 'Access denied - Admin privileges required' });
    }
    if (r.mustChangePassword) return res.status(403).json(PASSWORD_CHANGE_REQUIRED);
    // Policy: admins must have two-step sign-in on [Phase 4]
    if (!r.twoFactorEnabled && (await getSettings()).security.require2faForAdmins) {
      return res.status(403).json(TWO_FACTOR_SETUP_REQUIRED);
    }

    const permissions = permissionsFor(r.staff.adminRole);
    if (!required.every((p) => permissions.includes(p))) {
      return res
        .status(403)
        .json({ success: false, message: 'You do not have permission for this action' });
    }

    req.staff = r.staff;
    req.admin = {
      role: 'admin',
      email: r.email,
      id: r.staff.id,
      adminRole: r.staff.adminRole,
      permissions,
    };
    req.authVia = 'session';
    next();
  };
