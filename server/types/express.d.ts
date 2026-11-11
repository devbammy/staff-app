import type { Types } from 'mongoose';

/** Set by middleware/isStaff from the current DB row (not the JWT). */
export interface AuthStaff {
  id: string;
  role: 'admin' | 'manager' | 'staff' | 'siwes';
  name: string;
  department: Types.ObjectId | null;
}

/** Set by middleware/isAdmin from the admin JWT (env-based admin, no id). */
export interface AuthAdmin {
  role: 'admin';
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthStaff;
      admin?: AuthAdmin;
    }
  }
}

export {};
