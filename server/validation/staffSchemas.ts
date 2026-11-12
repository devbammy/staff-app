import { z } from 'zod';
import { nonEmpty, objectId } from '../middleware/validate.js';
import { ADMIN_ROLES } from '../models/Staff.js';
import { passwordRule } from './authSchemas.js';
import { employmentFields } from './peopleSchemas.js';

// 'admin' is deliberately excluded: admin access does not come from Staff
// rows, so creating one only produced an account that could do nothing. [UI-08]
export const STAFF_ROLES = ['staff', 'manager', 'siwes'] as const;

// One password policy everywhere (see validation/authSchemas.ts)
const password = passwordRule;

const email = z.string().trim().email();
const phone = z.string().trim().max(30);
const gender = z.enum(['male', 'female']);
const salary = z.coerce.number().min(0).max(1e10);
const departmentRef = z
  .union([objectId, z.literal(''), z.null()])
  .transform((v) => v || null);

export const createStaffSchema = z.object({
  name: nonEmpty(120),
  email,
  password,
  role: z.enum(STAFF_ROLES).default('staff'),
  department: departmentRef.optional(),
  salary: salary.optional(),
  phone: phone.optional(),
  gender: gender.optional(),
  ...employmentFields,
});

// Admin edits. Anything not listed (deductions, status, documents...) can't be
// set through this endpoint. [SEC-10]
export const updateStaffSchema = z
  .object({
    name: nonEmpty(120).optional(),
    email: email.optional(),
    password: password.optional(),
    role: z.enum(STAFF_ROLES).optional(),
    department: departmentRef.optional(),
    salary: salary.optional(),
    phone: phone.optional(),
    gender: gender.optional(),
    // Corrections. Dated changes (promotion, transfer…) go through
    // POST /api/people/:id/events so they appear in the history.
    ...employmentFields,
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');

// Staff self-service. Department is admin-managed; changing the password
// requires the current one. [SEC-11]
export const updateProfileSchema = z
  .object({
    name: nonEmpty(120).optional(),
    phone: phone.optional(),
    currentPassword: z.string().optional(),
    newPassword: password.optional(),
  })
  .refine((v) => !v.newPassword || v.currentPassword, {
    message: 'Current password is required to set a new one',
    path: ['currentPassword'],
  });

export const createDepartmentSchema = z.object({
  name: nonEmpty(100),
  teamLeadId: objectId,
  memberIds: z.array(objectId).max(1000).default([]),
});

export const teamLeadSchema = z.object({ teamLeadId: objectId });

export const membersSchema = z.object({
  memberIds: z.array(objectId).max(1000),
});

export const adminRoleSchema = z.object({
  adminRole: z.enum(ADMIN_ROLES).nullable(),
});
