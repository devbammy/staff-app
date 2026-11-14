import type { AdminRole } from '../models/Staff.js';

/**
 * Admin-panel permissions. Self-service (own attendance, leave, payslips…)
 * and team-lead features are granted by isStaff / isTeamLead, not here.
 */
export const PERMISSIONS = [
  'staff:read',
  'staff:manage',
  // Reveal encrypted identifiers (bank account, RSA PIN, tax ID, NHF)
  'staff:sensitive',
  // Document vault: upload, read and archive anyone's documents
  'documents:manage',
  'departments:manage',
  'attendance:read',
  // Schedules, holidays, kiosks, corrections, overtime and timesheets [3.2]
  'attendance:manage',
  'leave:approve',
  // Leave types, entitlements and balance adjustments [3.3]
  'leave:manage',
  'payroll:read',
  'payroll:manage',
  'reviews:manage',
  // Requisitions, candidates, offers, onboarding and offboarding [3.6]
  'recruitment:manage',
  // Approve a request to hire (budget): never the person who raised it
  'recruitment:approve',
  'tasks:manage',
  'tickets:manage',
  'announcements:manage',
  // Pulse surveys and anonymous feedback [3.7]
  'engagement:manage',
  // Asset register: add, assign, receive back, repair, retire [3.8]
  'assets:manage',
  'reports:read',
  'insights:read',
  'audit:read',
  'settings:manage',
  // Data requests (access, correction, deletion) and retention [Phase 4]
  'privacy:manage',
  // Grant/remove admin roles: super_admin only
  'roles:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const HR: Permission[] = [
  'staff:read',
  'staff:manage',
  'staff:sensitive',
  'documents:manage',
  'departments:manage',
  'attendance:read',
  'attendance:manage',
  'leave:approve',
  'leave:manage',
  'payroll:read',
  'reviews:manage',
  'recruitment:manage',
  'tasks:manage',
  'tickets:manage',
  'announcements:manage',
  'engagement:manage',
  'assets:manage',
  'reports:read',
  'insights:read',
  'audit:read',
  'settings:manage',
  'privacy:manage',
];

const FINANCE: Permission[] = [
  'staff:read',
  // Finance pays salaries, so it can see bank and statutory numbers
  'staff:sensitive',
  'attendance:read',
  'payroll:read',
  'payroll:manage',
  'reports:read',
  'recruitment:approve',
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
