import type { Types } from 'mongoose';
import type { AdminRole, StaffRole } from '../models/Staff.js';
import type { Permission } from '../lib/permissions.js';

/** Set by isStaff / authenticate from the current DB row (not the JWT). */
export interface AuthStaff {
  id: string;
  role: StaffRole;
  name: string;
  department: Types.ObjectId | null;
  adminRole: AdminRole | null;
}

/** Set by authorize() / isAdmin. */
export interface AuthAdmin {
  role: 'admin';
  email: string;
  /** Staff id of the admin account; absent only for legacy env-admin tokens */
  id?: string;
  adminRole: AdminRole;
  permissions: Permission[];
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthStaff;
      admin?: AuthAdmin;
      /** How the request authenticated */
      authVia?: 'session' | 'staffToken' | 'bearer' | 'adminToken';
    }
  }
}

export {};
