import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import Attendance from '../models/Attendance.js';
import AttendanceCorrection from '../models/AttendanceCorrection.js';
import Department from '../models/Department.js';
import Payroll from '../models/Payroll.js';
import SalaryHistory from '../models/SalaryHistory.js';
import Staff from '../models/Staff.js';
import { DEDUCTION_REASONS } from '../config/attendancePolicy.js';
import { AppError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import {
  formatMonthKey,
  lagosTimeOn,
  monthKeyOf,
  monthStartOf,
  workDateBounds,
  workDateOf,
} from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit, recordAuditSafe, SYSTEM_ACTOR } from './auditService.js';
import { clockTime, getSettings } from './settingsService.js';
import { planFor, plansFor } from './scheduleService.js';
import type { Id } from '../types/common.js';

// ---------- penalties (inside a transaction) ----------

/**
 * The person's payroll for that month is final (approved or paid, or a
 * payslip from before payroll runs), so its money can't change. A draft run
 * doesn't lock anything: it's recalculated. [3.4]
 */
export const isMonthLocked = async (
  staffId: Id,
  day: Date,
  session: ClientSession | null = null,
) =>
  Boolean(
    await Payroll.exists({
      staff: staffId,
      month: monthKeyOf(day),
      $or: [{ run: { $exists: false } }, { run: null }, { locked: true }],
    }).session(session),
  );

export const lockedMessage = (day: Date) =>
  `Payroll for ${formatMonthKey(monthKeyOf(day))} has already been approved, so this day’s attendance can’t change.`;

const addPenalty = async (
  req: Request | null,
  staffId: Id,
  day: Date,
  amount: number,
  reason: string,
  session: ClientSession | null,
) => {
  const { start, end } = workDateBounds(day);
  if (
    await SalaryHistory.exists({
      staff: staffId,
      reason,
      date: { $gte: start, $lte: end },
    }).session(session)
  ) {
    return 0;
  }
  if (amount <= 0) return 0;
  const [record] = await SalaryHistory.create(
    [
      {
        staff: staffId,
        date: day,
        amount,
        reason,
        month: monthStartOf(day),
        description: `Deduction for ${reason}`,
      },
    ],
    { session },
  );
  await recordAudit(
    req,
    {
      action: 'deduction.create',
      entity: { type: 'SalaryHistory', id: record._id, label: reason },
      after: { staff: String(staffId), date: day, amount, reason },
    },
    { session },
  );
  return 1;
};

const removePenalties = async (
  req: Request | null,
  staffId: Id,
  day: Date,
  reason: string,
  session: ClientSession | null,
) => {
  const { start, end } = workDateBounds(day);
  const rows = await SalaryHistory.find({
    staff: staffId,
    reason,
    date: { $gte: start, $lte: end },
  }).session(session);
  for (const row of rows) {
    await row.deleteOne({ session });
    await recordAudit(
      req,
      {
        action: 'deduction.reverse',
        entity: { type: 'SalaryHistory', id: row._id, label: reason },
        before: { staff: String(staffId), date: day, amount: row.amount, reason },
      },
      { session },
    );
  }
  return rows.length;
};

// ---------- overtime ----------

/** Minutes worked past the scheduled end, if it reaches the threshold. */
export const overtimeMinutes = (
  clockOut: Date,
  scheduledEnd: Date | null | undefined,
  minMinutes: number,
) => {
  if (!scheduledEnd) return 0;
  const minutes = Math.floor((clockOut.getTime() - scheduledEnd.getTime()) / 60000);
  return minutes >= Math.max(minMinutes, 1) ? minutes : 0;
};

export const workedHours = (clockIn: Date, clockOut: Date) =>
  Math.round(((clockOut.getTime() - clockIn.getTime()) / 3_600_000) * 100) / 100;

// ---------- missed clock-outs ----------

/**
 * Close every open day before today at its scheduled end (or the clock-in
 * time, if that was later) and flag it. Idempotent; called by the job tick.
 */
export const autoClockOut = async (now = new Date()) => {
  const today = workDateOf(now);
  const open = await Attendance.find({
    date: { $lt: today },
    clockInTime: { $exists: true, $ne: null },
    $or: [{ clockOutTime: { $exists: false } }, { clockOutTime: null }],
  });
  let closed = 0;
  for (const record of open) {
    try {
      const scheduledEnd =
        record.scheduledEnd ?? (await planFor(record.staff, record.date)).window.endsAt;
      const clockOut =
        scheduledEnd > record.clockInTime! ? scheduledEnd : record.clockInTime!;
      const updated = await Attendance.updateOne(
        {
          _id: record._id,
          $or: [{ clockOutTime: { $exists: false } }, { clockOutTime: null }],
        },
        {
          $set: {
            clockOutTime: clockOut,
            workedHours: workedHours(record.clockInTime!, clockOut),
            scheduledEnd,
            autoClockedOut: true,
            overtimeMinutes: 0,
            overtimeStatus: null,
          },
        },
      );
      if (updated.modifiedCount) {
        closed += 1;
        await recordAuditSafe(
          null,
          {
            action: 'attendance.auto_clock_out',
            entity: {
              type: 'Attendance',
              id: record._id,
              label: record.date.toISOString().slice(0, 10),
            },
            after: { staff: String(record.staff), clockOutTime: clockOut },
          },
          { actor: SYSTEM_ACTOR },
        );
      }
    } catch (error) {
      console.error(`❌ Auto clock-out failed for ${record._id}:`, error);
    }
  }
  return closed;
};

// ---------- holidays ----------

/**
 * A holiday was added for a day that has already happened (or is today):
 * turn that day's absences into 'holiday' and reverse their penalties,
 * except in months whose payroll exists.
 */
export const excuseAbsencesForHoliday = async (
  req: Request | null,
  date: Date,
  session: ClientSession | null,
) => {
  const day = workDateOf(date);
  if (day > workDateOf(new Date())) return { excused: 0, locked: 0 };
  const absences = await Attendance.find({
    date: day,
    status: 'absent',
    $or: [{ clockInTime: { $exists: false } }, { clockInTime: null }],
  }).session(session);
  let excused = 0;
  let locked = 0;
  for (const a of absences) {
    if (await isMonthLocked(a.staff, day, session)) {
      locked += 1;
      continue;
    }
    a.status = 'holiday';
    a.salaryDeducted = false;
    await a.save({ session });
    await removePenalties(req, a.staff, day, DEDUCTION_REASONS.absent, session);
    excused += 1;
  }
  return { excused, locked };
};

// ---------- who may approve ----------

/**
 * HR (attendance:manage) approves for anyone; a team lead approves for the
 * people who report to them (explicit manager, or members of the
 * department they lead). Nobody approves their own.
 */
export const canApproveFor = async (req: Request, staffId: Id) => {
  if (String(staffId) === req.staff!.id) return false;
  if (hasPermission(req.staff!.adminRole, 'attendance:manage')) return true;
  if (req.staff!.role !== 'manager') return false;
  const target = await Staff.findById(staffId).select('manager department').lean();
  if (!target) return false;
  if (target.manager && String(target.manager) === req.staff!.id) return true;
  if (!target.department) return false;
  return Boolean(
    await Department.exists({ _id: target.department, teamLead: req.staff!.id }),
  );
};

/** Staff ids a team lead approves for (for list filters). */
export const reportsOf = async (leadId: Id) => {
  const led = await Department.find({ teamLead: leadId }).select('_id').lean();
  const people = await Staff.find({
    _id: { $ne: leadId },
    $or: [{ manager: leadId }, { department: { $in: led.map((d) => d._id) } }],
  })
    .select('_id')
    .lean();
  return people.map((p) => p._id);
};

/** List filter: everyone for HR, else the lead's reports. */
export const approverScope = async (req: Request) =>
  hasPermission(req.staff!.adminRole, 'attendance:manage')
    ? {}
    : { staff: { $in: await reportsOf(req.staff!.id) } };

// ---------- corrections ----------

const hhmmToInstant = (day: Date, hhmm: string) => {
  const { hours, minutes } = clockTime(hhmm);
  return lagosTimeOn(day, hours, minutes);
};

/** Approve or reject a correction. Approval rewrites the day and its penalties. */
export const decideCorrection = async (
  req: Request,
  correctionId: Id,
  decision: 'approved' | 'rejected',
  note: string | null | undefined,
) =>
  withTransaction(async (session) => {
    const correction = await AttendanceCorrection.findOne({
      _id: correctionId,
      status: 'pending',
    }).session(session);
    if (!correction)
      throw new AppError('This request was already decided or cancelled', 404);
    if (!(await canApproveFor(req, correction.staff))) {
      throw new AppError(
        'You can only decide requests from people who report to you',
        403,
      );
    }

    const reviewedBy = { id: req.staff!.id, name: req.staff!.name };
    if (decision === 'rejected') {
      correction.set({
        status: 'rejected',
        reviewedBy,
        reviewedAt: new Date(),
        reviewNote: note ?? undefined,
      });
      await correction.save({ session });
      await recordAudit(
        req,
        {
          action: 'attendance.correction_reject',
          entity: { type: 'AttendanceCorrection', id: correction._id },
          before: { status: 'pending' },
          after: { status: 'rejected', reviewNote: note ?? null },
        },
        { session },
      );
      return correction;
    }

    const day = correction.date;
    if (await isMonthLocked(correction.staff, day, session)) {
      throw new AppError(lockedMessage(day), 409);
    }
    const settings = await getSettings();
    const plan = await planFor(correction.staff, day);
    const record =
      (await Attendance.findOne({ staff: correction.staff, date: day }).session(
        session,
      )) ?? new Attendance({ staff: correction.staff, date: day });
    const before = {
      status: record.status,
      clockInTime: record.clockInTime ?? null,
      clockOutTime: record.clockOutTime ?? null,
    };

    const clockIn = correction.clockIn
      ? hhmmToInstant(day, correction.clockIn)
      : (record.clockInTime ?? null);
    const clockOut = correction.clockOut
      ? hhmmToInstant(day, correction.clockOut)
      : (record.clockOutTime ?? null);
    if (!clockIn)
      throw new AppError('This day has no clock-in time, so add one to the request');
    if (clockOut && clockOut <= clockIn) {
      throw new AppError('Clock-out must be after clock-in');
    }

    const statusAfter = clockIn >= plan.window.late ? 'late' : 'present';
    let penaltiesReversed = 0;
    let penaltiesAdded = 0;
    penaltiesReversed += await removePenalties(
      req,
      correction.staff,
      day,
      DEDUCTION_REASONS.absent,
      session,
    );
    if (statusAfter === 'late') {
      penaltiesAdded += await addPenalty(
        req,
        correction.staff,
        day,
        settings.attendance.penalties.late,
        DEDUCTION_REASONS.late,
        session,
      );
    } else {
      penaltiesReversed += await removePenalties(
        req,
        correction.staff,
        day,
        DEDUCTION_REASONS.late,
        session,
      );
    }

    record.set({
      status: statusAfter,
      clockInTime: clockIn,
      clockOutTime: clockOut ?? undefined,
      workedHours: clockOut ? workedHours(clockIn, clockOut) : 0,
      scheduledEnd: plan.window.endsAt,
      salaryDeducted: statusAfter === 'late',
      autoClockedOut: false,
      corrected: true,
      mode: record.mode ?? 'office',
    });
    const ot = clockOut
      ? overtimeMinutes(
          clockOut,
          plan.window.endsAt,
          settings.attendance.overtimeMinMinutes,
        )
      : 0;
    record.overtimeMinutes = ot;
    record.overtimeStatus = ot > 0 ? (record.overtimeStatus ?? 'pending') : null;
    await record.save({ session });

    correction.set({
      status: 'approved',
      reviewedBy,
      reviewedAt: new Date(),
      reviewNote: note ?? undefined,
      outcome: {
        statusBefore: before.status,
        statusAfter,
        penaltiesReversed,
        penaltiesAdded,
      },
    });
    await correction.save({ session });

    await recordAudit(
      req,
      {
        action: 'attendance.correct',
        entity: {
          type: 'Attendance',
          id: record._id,
          label: day.toISOString().slice(0, 10),
        },
        before,
        after: {
          status: statusAfter,
          clockInTime: clockIn,
          clockOutTime: clockOut,
        },
        meta: {
          correction: String(correction._id),
          staff: String(correction.staff),
          penaltiesReversed,
          penaltiesAdded,
        },
      },
      { session },
    );
    return correction;
  });

/** Plans for a list of people on a day (re-exported for controllers). */
export { plansFor };
