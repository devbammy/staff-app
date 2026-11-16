import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import Staff, { type StaffDocument } from '../models/Staff.js';
import Department from '../models/Department.js';
import EmploymentEvent, { type EmploymentEventType } from '../models/EmploymentEvent.js';
import { AppError } from '../lib/errors.js';
import { workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { departmentLedBy, setStaffDepartment } from './departmentService.js';
import { issueCard, revokeCards } from './idCardService.js';
import type { EmploymentEventInput } from '../validation/peopleSchemas.js';
import type { Id } from '../types/common.js';

/**
 * Employment lifecycle [3.1]: probation → confirmed → promoted, transferred,
 * suspended → exit. Each change updates the current values on Staff and adds
 * a dated EmploymentEvent, in one transaction with its audit entry.
 */

interface Change {
  field: string;
  from: unknown;
  to: unknown;
  fromLabel?: string;
  toLabel?: string;
}

const norm = (v: unknown): unknown => {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && 'toHexString' in (v as object)) return String(v);
  return v;
};

const recordedBy = (req: Request | null) =>
  req?.staff ? { id: req.staff.id, name: req.staff.name } : { name: 'System' };

/**
 * Throw unless `managerId` can manage `staffId`: an active person, not
 * themselves, and not someone who (indirectly) reports to them.
 */
export const assertValidManager = async (
  staffId: Id | null,
  managerId: Id | null | undefined,
  session: ClientSession | null = null,
) => {
  if (!managerId) return null;
  if (staffId && String(managerId) === String(staffId)) {
    throw new AppError('Someone can’t be their own manager');
  }
  const manager = await Staff.findById(managerId)
    .select('name status manager')
    .session(session);
  if (!manager || manager.status === 'terminated') {
    throw new AppError('Choose an active person as manager');
  }
  if (staffId) {
    let cursor: unknown = manager.manager;
    for (let hops = 0; cursor && hops < 100; hops += 1) {
      if (String(cursor) === String(staffId)) {
        throw new AppError(
          `${manager.name} reports to this person, so they can’t be their manager`,
        );
      }
      const next = await Staff.findById(cursor).select('manager').session(session);
      cursor = next?.manager ?? null;
    }
  }
  return manager;
};

const departmentLabel = async (id: unknown, session: ClientSession | null) =>
  id ? ((await Department.findById(id).select('name').session(session))?.name ?? '') : '';

const personLabel = async (id: unknown, session: ClientSession | null) =>
  id ? ((await Staff.findById(id).select('name').session(session))?.name ?? '') : '';

const snapshot = (staff: StaffDocument) => ({
  jobTitle: staff.jobTitle ?? null,
  grade: staff.grade ?? null,
  salary: staff.salary ?? null,
  department: staff.department ? String(staff.department) : null,
  manager: staff.manager ? String(staff.manager) : null,
  workLocation: staff.workLocation ?? null,
  employmentStage: staff.employmentStage ?? null,
  probationEndDate: staff.probationEndDate ?? null,
  status: staff.status ?? 'active',
});

/** The 'hired' event for a new account (called on create and import). */
export const recordHire = async (
  req: Request | null,
  staff: StaffDocument,
  session: ClientSession | null = null,
) => {
  const changes: Change[] = [];
  const add = (field: string, to: unknown, toLabel?: string) => {
    if (to != null && to !== '')
      changes.push({ field, from: null, to: norm(to), toLabel });
  };
  add('jobTitle', staff.jobTitle);
  add('grade', staff.grade);
  add('department', staff.department, await departmentLabel(staff.department, session));
  add('salary', staff.salary);
  add('employmentType', staff.employmentType);
  await EmploymentEvent.create(
    [
      {
        staff: staff._id,
        type: 'hired',
        effectiveDate: staff.startDate ?? workDateOf(new Date()),
        changes,
        recordedBy: recordedBy(req),
      },
    ],
    { session },
  );
  // Every new person gets an ID card, in the same transaction [ID cards]
  await issueCard(req, staff._id, { session });
};

/** The stage a new hire starts in: probation when an end date is set. */
export const initialStage = (probationEndDate: Date | null | undefined) =>
  probationEndDate ? 'probation' : 'confirmed';

const AUDIT_ACTION: Partial<Record<EmploymentEventType, string>> = {
  exited: 'staff.deactivate',
  rejoined: 'staff.reactivate',
};

/** Apply one lifecycle change. Returns the new event. */
export const applyEmploymentEvent = async (
  req: Request | null,
  staffId: Id,
  input: EmploymentEventInput,
) =>
  withTransaction(async (session) => {
    const staff = await Staff.findById(staffId).session(session);
    if (!staff) throw new AppError('Staff not found', 404);

    const today = workDateOf(new Date());
    const effectiveDate = input.effectiveDate ?? today;
    if (effectiveDate.getTime() > today.getTime()) {
      throw new AppError(
        'Record a change on or after the day it takes effect. Future dates aren’t supported yet.',
      );
    }

    const terminated = staff.status === 'terminated';
    const stage = staff.employmentStage ?? 'confirmed';
    if (terminated && input.type !== 'rejoined') {
      throw new AppError(
        input.type === 'exited'
          ? 'Staff is already deactivated'
          : 'This person has left. Record that they rejoined first.',
      );
    }
    if (!terminated && input.type === 'rejoined') {
      throw new AppError('This person is still employed');
    }
    if (stage === 'suspended' && !['reinstated', 'exited'].includes(input.type)) {
      throw new AppError('This person is suspended. Reinstate them first.');
    }

    const before = snapshot(staff);
    const changes: Change[] = [];
    const set = (field: string, to: unknown, labels: Partial<Change> = {}) => {
      const from = staff.get(field);
      if (JSON.stringify(norm(from)) === JSON.stringify(norm(to))) return;
      changes.push({ field, from: norm(from), to: norm(to), ...labels });
      staff.set(field, to ?? undefined);
    };
    let newDepartment: Id | null | undefined;

    switch (input.type) {
      case 'confirmed':
        if (stage !== 'probation')
          throw new AppError('Only someone on probation can be confirmed');
        set('employmentStage', 'confirmed');
        break;
      case 'probation_extended':
        if (stage !== 'probation') throw new AppError('This person isn’t on probation');
        set('probationEndDate', input.probationEndDate);
        break;
      case 'promoted':
        if (input.jobTitle !== undefined) set('jobTitle', input.jobTitle);
        if (input.grade !== undefined) set('grade', input.grade);
        if (input.salary !== undefined) set('salary', input.salary);
        break;
      case 'salary_change':
        set('salary', input.salary);
        break;
      case 'transferred': {
        if (input.department !== undefined) {
          const changing =
            String(input.department ?? '') !== String(staff.department ?? '');
          if (changing) {
            const led = await departmentLedBy(staff._id).session(session);
            if (led) {
              throw new AppError(
                `This person leads "${led.name}". Assign a new team lead before moving them.`,
              );
            }
            if (
              input.department &&
              !(await Department.exists({ _id: input.department }).session(session))
            ) {
              throw new AppError('Department not found');
            }
            changes.push({
              field: 'department',
              from: norm(staff.department),
              to: norm(input.department),
              fromLabel: await departmentLabel(staff.department, session),
              toLabel: await departmentLabel(input.department, session),
            });
            newDepartment = input.department;
          }
        }
        if (input.manager !== undefined) {
          await assertValidManager(staff._id, input.manager, session);
          set('manager', input.manager, {
            fromLabel: await personLabel(staff.manager, session),
            toLabel: await personLabel(input.manager, session),
          });
        }
        if (input.workLocation !== undefined) set('workLocation', input.workLocation);
        break;
      }
      case 'suspended':
        set('employmentStage', 'suspended');
        // Record the stage they return to on reinstatement
        changes[0] = { ...changes[0], from: stage };
        break;
      case 'reinstated': {
        if (stage !== 'suspended') throw new AppError('This person isn’t suspended');
        const last = await EmploymentEvent.findOne({
          staff: staff._id,
          type: 'suspended',
        })
          .sort({ effectiveDate: -1, createdAt: -1 })
          .session(session);
        const previous = last?.changes.find((c) => c.field === 'employmentStage')?.from;
        set('employmentStage', previous === 'probation' ? 'probation' : 'confirmed');
        break;
      }
      case 'exited': {
        const led = await departmentLedBy(staff._id).session(session);
        if (led) {
          throw new AppError(
            `This person leads "${led.name}". Assign a new team lead first.`,
          );
        }
        if (staff.adminRole === 'super_admin') {
          const others = await Staff.countDocuments({
            adminRole: 'super_admin',
            _id: { $ne: staff._id },
            status: { $ne: 'terminated' },
          }).session(session);
          if (others === 0) {
            throw new AppError(
              'This is the only super admin. Make someone else super admin first.',
            );
          }
        }
        set('status', 'terminated');
        staff.terminatedAt = new Date();
        if (staff.department) {
          changes.push({
            field: 'department',
            from: norm(staff.department),
            to: null,
            fromLabel: await departmentLabel(staff.department, session),
          });
          newDepartment = null;
        }
        break;
      }
      case 'rejoined':
        set('status', 'active');
        staff.terminatedAt = undefined;
        break;
    }

    if (changes.length === 0) throw new AppError('Nothing changed');

    // A salary structure scales with the new salary, keeping its proportions [3.4]
    const salaryChange = changes.find((c) => c.field === 'salary');
    if (salaryChange && staff.pay && Number(salaryChange.from) > 0) {
      const factor = Number(salaryChange.to) / Number(salaryChange.from);
      const k = (n?: number | null) => Math.round((n ?? 0) * factor * 100) / 100;
      const basic = k(staff.pay.basic);
      const housing = k(staff.pay.housing);
      const allowances = staff.pay.allowances.map((a) => ({
        name: a.name,
        amount: k(a.amount),
        taxable: a.taxable,
      }));
      // Transport takes the rounding remainder so the total is exact
      const transport =
        Math.round(
          (Number(salaryChange.to) -
            basic -
            housing -
            allowances.reduce((s, a) => s + a.amount, 0)) *
            100,
        ) / 100;
      staff.set('pay', {
        basic,
        housing,
        transport,
        allowances,
        annualRent: staff.pay.annualRent ?? 0,
      });
    }

    await staff.save({ session });
    if (newDepartment !== undefined) {
      await setStaffDepartment(staff._id, newDepartment, session);
    }

    const [event] = await EmploymentEvent.create(
      [
        {
          staff: staff._id,
          type: input.type,
          effectiveDate,
          changes,
          exitReason: input.type === 'exited' ? input.exitReason : null,
          note: input.note ?? undefined,
          recordedBy: recordedBy(req),
        },
      ],
      { session },
    );

    await recordAudit(
      req,
      {
        action: AUDIT_ACTION[input.type] ?? `employment.${input.type}`,
        entity: { type: 'Staff', id: staff._id, label: staff.name },
        before,
        after: {
          ...snapshot(staff),
          ...(newDepartment !== undefined && {
            department: newDepartment ? String(newDepartment) : null,
          }),
        },
        meta: { eventId: String(event._id), effectiveDate: effectiveDate.toISOString() },
      },
      { session },
    );

    // A leaver's card stops verifying; someone who rejoins gets a new one [ID cards]
    if (input.type === 'exited') await revokeCards(req, staff._id, 'Left', session);
    if (input.type === 'rejoined')
      await issueCard(req, staff._id, { session, reason: 'Rejoined' });

    return event;
  });

export const listEmploymentEvents = (staffId: Id) =>
  EmploymentEvent.find({ staff: staffId })
    .sort({ effectiveDate: -1, createdAt: -1 })
    .lean();
