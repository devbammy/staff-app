import type { AdminRole } from '../models/Staff.js';

/**
 * Admin-panel permissions. Self-service (own attendance, leave, payslips…)
 * and team-lead features are granted by isStaff / isTeamLead, not here.
 */
export const PERMISSIONS = [
  'staff:read',
  'staff:manage',
  'departments:manage',
  'attendance:read',
  'leave:approve',
  'payroll:read',
  'payroll:manage',
  'reviews:manage',
  'tasks:manage',
  'tickets:manage',
  'announcements:manage',
  'reports:read',
  'insights:read',
  'audit:read',
  'settings:manage',
  // Grant/remove admin roles: super_admin only
  'roles:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const HR: Permission[] = [
  'staff:read',
  'staff:manage',
  'departments:manage',
  'attendance:read',
  'leave:approve',
  'payroll:read',
  'reviews:manage',
  'tasks:manage',
  'tickets:manage',
  'announcements:manage',
  'reports:read',
  'insights:read',
  'audit:read',
  'settings:manage',
];

const FINANCE: Permission[] = [
  'staff:read',
  'attendance:read',
  'payroll:read',
  'payroll:manage',
  'reports:read',
];

/** Role → permission matrix. super_admin can do everything. */
export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  super_admin: PERMISSIONS,
  hr_admin: HR,
  finance: FINANCE,
};

export const permissionsFor = (adminRole: AdminRole | null | undefined): Permission[] =>
  adminRole ? [...ROLE_PERMISSIONS[adminRole]] : [];

export const hasPermission = (
  adminRole: AdminRole | null | undefined,
  permission: Permission,
): boolean => permissionsFor(adminRole).includes(permission);
