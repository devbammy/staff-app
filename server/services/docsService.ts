import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { permissionsFor } from '../lib/permissions.js';
import type { AdminRole, StaffRole } from '../models/Staff.js';
import { DOC_GROUPS, DOCS, type DocAudience, type DocSection } from '../content/docs.js';

/**
 * The Docs page [Phase 4]: each person gets the sections for the parts of
 * the app they can use. Super admins and HR read everything, so they can
 * answer questions about any screen. Filtering happens here, not in the
 * client, so admin-only text never reaches a staff browser.
 */
export interface DocViewer {
  role: StaffRole;
  adminRole: AdminRole | null;
  employmentType?: string | null;
}

const TIMESHEET_TYPES = ['contract', 'part_time'];

/** Super admins and HR see every section. */
export const readsAllDocs = (viewer: DocViewer) =>
  viewer.adminRole === 'super_admin' || viewer.adminRole === 'hr_admin';

export const canReadDoc = (viewer: DocViewer, audience: DocAudience): boolean => {
  if (readsAllDocs(viewer)) return true;
  // The seeded system admin row has no self-service screens
  const employee = viewer.role !== 'admin';
  switch (audience) {
    case 'everyone':
      return true;
    case 'employee':
      return employee;
    case 'timesheet':
      return employee && TIMESHEET_TYPES.includes(viewer.employmentType ?? '');
    case 'teamLead':
      return viewer.role === 'manager';
    case 'admin':
      return Boolean(viewer.adminRole);
    default:
      return permissionsFor(viewer.adminRole).includes(audience.permission);
  }
};

export type PresentedDoc = Omit<DocSection, 'audience'>;

export const docsFor = (viewer: DocViewer): PresentedDoc[] =>
  DOCS.filter((s) => canReadDoc(viewer, s.audience)).map(
    ({ audience: _a, ...section }) => section,
  );

/** For GET /api/docs: the viewer is read from their current record. */
export const docsForStaff = async (staffId: string) => {
  const staff = await Staff.findById(staffId).select('role adminRole employmentType');
  if (!staff) throw new AppError('Not found', 404);
  const viewer: DocViewer = {
    role: staff.role,
    adminRole: staff.adminRole ?? null,
    employmentType: staff.employmentType ?? null,
  };
  const sections = docsFor(viewer);
  return {
    groups: DOC_GROUPS.filter((g) => sections.some((s) => s.group === g)),
    sections,
    fullAccess: readsAllDocs(viewer),
  };
};
