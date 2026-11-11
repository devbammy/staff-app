import type { Request, RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import Staff from '../models/Staff.js';
import { env } from '../config/env.js';
import { type Permission, PERMISSIONS, permissionsFor } from '../lib/permissions.js';
import { issuedBeforePasswordChange, SESSION_COOKIE } from '../services/authService.js';
import type { AuthStaff } from '../types/express.js';

type TokenSource = NonNullable<Request['authVia']>;

const verify = (token: string): JwtPayload | null => {
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    return typeof decoded === 'string' ? null : decoded;
  } catch {
    return null;
  }
};

/** First staff credential on the request: new session, legacy cookie, header. */
const staffToken = (req: Request): { token: string; via: TokenSource } | null => {
  if (req.cookies?.[SESSION_COOKIE])
    return { token: req.cookies[SESSION_COOKIE], via: 'session' };
  if (req.cookies?.staffToken)
    return { token: req.cookies.staffToken, via: 'staffToken' };
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return { token: header.slice(7), via: 'bearer' };
  return null;
};

type Resolved =
  | {
      ok: true;
      staff: AuthStaff;
      email: string;
      via: TokenSource;
      mustChangePassword: boolean;
    }
  | { ok: false; status: number; message: string };

/** Load the signed-in staff account from the current DB row. */
const resolveStaff = async (req: Request): Promise<Resolved> => {
  const found = staffToken(req);
  if (!found)
    return { ok: false, status: 401, message: 'Not authorized - Please log in' };

  const payload = verify(found.token);
  const id = payload?.sub ?? payload?.id;
  if (!payload || !id) {
    return { ok: false, status: 401, message: 'Invalid or expired session' };
  }

  const staff = await Staff.findById(id).select(
    'name email role department status adminRole passwordChangedAt mustChangePassword',
  );
  if (
    !staff ||
    staff.status === 'terminated' ||
    issuedBeforePasswordChange(staff, payload.iat)
  ) {
    return {
      ok: false,
      status: 401,
      message: 'Session is no longer valid. Please log in again.',
    };
  }

  return {
    ok: true,
    via: found.via,
    email: staff.email,
    mustChangePassword: Boolean(staff.mustChangePassword),
    staff: {
      id: String(staff._id),
      role: staff.role,
      name: staff.name,
      department: staff.department ?? null,
      adminRole: staff.adminRole ?? null,
    },
  };
};

// New-UI sessions must change a temporary password before doing anything
// else; legacy cookies (old UI) aren't blocked so the old UI keeps working.
const passwordChangeBlocked = (r: Extract<Resolved, { ok: true }>) =>
  r.via === 'session' && r.mustChangePassword;

const PASSWORD_CHANGE_REQUIRED = {
  success: false,
  code: 'PASSWORD_CHANGE_REQUIRED',
  message: 'You must change your password before continuing.',
};

/**
 * Any signed-in staff account. Authorizes against the *current* DB role, so
 * promotions/demotions apply immediately. [SEC-14]
 * `allowPendingPasswordChange` is for the auth endpoints themselves.
 */
export const authenticate =
  ({ allowPendingPasswordChange = false } = {}): RequestHandler =>
  async (req, res, next) => {
    const r = await resolveStaff(req);
    if (r.ok === false) {
      return res.status(r.status).json({ success: false, message: r.message });
    }
    if (!allowPendingPasswordChange && passwordChangeBlocked(r)) {
      return res.status(403).json(PASSWORD_CHANGE_REQUIRED);
    }
    req.staff = r.staff;
    req.authVia = r.via;
    next();
  };

/**
 * Admin-panel access requiring every listed permission (none listed = any
 * admin role). Accepts a legacy adminToken cookie (old UI; treated as
 * super_admin until it expires) or a staff session with an adminRole.
 */
export const authorize =
  (...required: Permission[]): RequestHandler =>
  async (req, res, next) => {
    const legacy = req.cookies?.adminToken ? verify(req.cookies.adminToken) : null;
    if (legacy?.role === 'admin') {
      const adminRole = legacy.adminRole ?? 'super_admin';
      const permissions = legacy.adminRole ? permissionsFor(adminRole) : [...PERMISSIONS];
      if (!required.every((p) => permissions.includes(p))) {
        return res
          .status(403)
          .json({
            success: false,
            message: 'You do not have permission for this action',
          });
      }
      req.admin = {
        role: 'admin',
        email: String(legacy.email),
        id: legacy.sub,
        adminRole,
        permissions,
      };
      req.authVia = 'adminToken';
      return next();
    }

    const r = await resolveStaff(req);
    if (!r.ok) {
      return res
        .status(401)
        .json({ success: false, message: 'Not authorized - Admin login required' });
    }
    if (!r.staff.adminRole) {
      return res
        .status(403)
        .json({ success: false, message: 'Access denied - Admin privileges required' });
    }
    if (passwordChangeBlocked(r)) return res.status(403).json(PASSWORD_CHANGE_REQUIRED);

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
    req.authVia = r.via;
    next();
  };
