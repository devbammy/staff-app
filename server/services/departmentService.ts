import Department from '../models/Department.js';
import Staff from '../models/Staff.js';
import type { ClientSession } from 'mongoose';
import type { Id } from '../types/common.js';
import { AppError } from '../lib/errors.js';

/**
 * Department membership rules [BUG-14][BUG-15][BUG-17]
 *  - Staff.department is the source of truth; Department.members mirrors it.
 *    Every membership change goes through this module so both stay in sync.
 *  - A staff member belongs to at most one department.
 *  - A department's team lead is always one of its members.
 *  - A manager leads at most one department.
 */

export class DepartmentRuleError extends AppError {}

/** Move a staff member into `departmentId` (or out of all, when null). */
export const setStaffDepartment = async (
  staffId: Id,
  departmentId: Id | null,
  session: ClientSession | null = null,
): Promise<void> => {
  await Department.updateMany(
    { members: staffId, ...(departmentId ? { _id: { $ne: departmentId } } : {}) },
    { $pull: { members: staffId } },
    { session: session ?? undefined },
  );
  if (departmentId) {
    await Department.updateOne(
      { _id: departmentId },
      { $addToSet: { members: staffId } },
      { session: session ?? undefined },
    );
  }
  await Staff.updateOne(
    { _id: staffId },
    { department: departmentId ?? null },
    { session: session ?? undefined },
  );
};

/** The department this staff member leads, if any. */
export const departmentLedBy = (staffId: Id) =>
  Department.findOne({ teamLead: staffId }).select('_id name');

/** Throw if any of these staff lead a department other than `exceptDeptId`. */
const assertNotLeadingElsewhere = async (
  staffIds: Id[],
  exceptDeptId: Id | null,
): Promise<void> => {
  const led = await Department.findOne({
    teamLead: { $in: staffIds },
    ...(exceptDeptId ? { _id: { $ne: exceptDeptId } } : {}),
  }).select('name teamLead');
  if (led) {
    throw new DepartmentRuleError(
      `A selected staff member already leads "${led.name}". Reassign that team lead first.`,
    );
  }
};

const assertActiveManager = async (teamLeadId: Id): Promise<void> => {
  const lead = await Staff.findById(teamLeadId).select('role status');
  if (!lead || lead.role !== 'manager' || lead.status === 'terminated') {
    throw new DepartmentRuleError(
      'Team lead must be an active staff member with the manager role',
    );
  }
};

const assertActiveStaff = async (ids: Id[]): Promise<void> => {
  const count = await Staff.countDocuments({
    _id: { $in: ids },
    status: { $ne: 'terminated' },
  });
  if (count !== ids.length) {
    throw new DepartmentRuleError('One or more members are invalid or terminated');
  }
};

const unique = (ids: Id[]): string[] => [...new Set(ids.map(String))];

export interface CreateDepartmentInput {
  name: string;
  teamLeadId: string;
  memberIds?: string[];
}

export const createDepartment = async ({
  name,
  teamLeadId,
  memberIds = [],
}: CreateDepartmentInput) => {
  await assertActiveManager(teamLeadId);
  const members = unique([...memberIds, teamLeadId]);
  await assertActiveStaff(members);
  await assertNotLeadingElsewhere(members, null);

  const department = await Department.create({
    name,
    teamLead: teamLeadId,
    members: [],
  });
  for (const id of members) await setStaffDepartment(id, department._id);
  return Department.findById(department._id);
};

export const changeTeamLead = async (departmentId: Id, teamLeadId: Id) => {
  const department = await Department.findById(departmentId);
  if (!department) throw new DepartmentRuleError('Department not found', 404);

  await assertActiveManager(teamLeadId);
  await assertNotLeadingElsewhere([teamLeadId], departmentId);

  department.set('teamLead', teamLeadId);
  await department.save();
  // The lead must be a member (moves them from any other department)
  await setStaffDepartment(teamLeadId, department._id);
  return Department.findById(department._id);
};

export const replaceMembers = async (departmentId: Id, memberIds: Id[] = []) => {
  const department = await Department.findById(departmentId);
  if (!department) throw new DepartmentRuleError('Department not found', 404);

  const next = unique([...memberIds, department.teamLead]);
  await assertActiveStaff(next);
  await assertNotLeadingElsewhere(next, departmentId);

  const current = department.members.map(String);
  const removed = current.filter((id) => !next.includes(id));
  const added = next.filter((id) => !current.includes(id));

  for (const id of removed) await setStaffDepartment(id, null);
  for (const id of added) await setStaffDepartment(id, department._id);
  return Department.findById(department._id);
};
