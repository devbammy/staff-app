import type { Request, RequestHandler } from 'express';
import Attendance from '../models/Attendance.js';
import AttendanceCorrection from '../models/AttendanceCorrection.js';
import Department from '../models/Department.js';
import Holiday from '../models/Holiday.js';
import Kiosk from '../models/Kiosk.js';
import Staff from '../models/Staff.js';
import Timesheet from '../models/Timesheet.js';
import WorkSchedule from '../models/WorkSchedule.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import {
  addDays,
  parseMonthKey,
  parseWorkDate,
  weekStartOf,
  workDateOf,
} from '../lib/time.js';
import { recordAudit } from '../services/auditService.js';
import { getSettings } from '../services/settingsService.js';
import { planFor } from '../services/scheduleService.js';
import {
  approverScope,
  canApproveFor,
  decideCorrection,
  isMonthLocked,
  lockedMessage,
} from '../services/attendanceService.js';
import { addHoliday, seedNigerianHolidays } from '../services/holidayService.js';
import {
  createKiosk,
  currentCode,
  kioskFromToken,
  STEP_SECONDS,
} from '../services/kioskService.js';

const me = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });
const isHr = (req: Request) => hasPermission(req.staff!.adminRole, 'attendance:manage');

// ===================== schedules =====================

export const listSchedules: RequestHandler = async (_req, res) => {
  try {
    const [schedules, staffCounts, deptCounts, settings] = await Promise.all([
      WorkSchedule.find({ active: true }).sort({ name: 1 }).lean(),
      Staff.aggregate([
        { $match: { schedule: { $ne: null }, status: { $ne: 'terminated' } } },
        { $group: { _id: '$schedule', n: { $sum: 1 } } },
      ]),
      Department.aggregate([
        { $match: { schedule: { $ne: null } } },
        { $group: { _id: '$schedule', n: { $sum: 1 }, names: { $push: '$name' } } },
      ]),
      getSettings(),
    ]);
    const people = new Map(staffCounts.map((c) => [String(c._id), c.n]));
    const depts = new Map(deptCounts.map((c) => [String(c._id), c.names]));
    const a = settings.attendance;
    res.json({
      success: true,
      default: {
        name: 'Standard hours',
        clockInOpens: a.clockInOpens,
        lateAfter: a.lateAfter,
        clockInCloses: a.clockInCloses,
        absentJobAt: a.absentJobAt,
        endsAt: a.endsAt,
        week: a.week,
      },
      schedules: schedules.map((s) => ({
        ...s,
        people: people.get(String(s._id)) ?? 0,
        departments: depts.get(String(s._id)) ?? [],
      })),
    });
  } catch (error) {
    respondWithError(res, error, 'List schedules');
  }
};

export const createSchedule: RequestHandler = async (req, res) => {
  try {
    const schedule = await WorkSchedule.create(req.body);
    await recordAudit(req, {
      action: 'schedule.create',
      entity: { type: 'WorkSchedule', id: schedule._id, label: schedule.name },
      after: req.body,
    });
    res.status(201).json({ success: true, message: 'Schedule added', schedule });
  } catch (error) {
    respondWithError(res, error, 'Create schedule');
  }
};

export const updateSchedule: RequestHandler = async (req, res) => {
  try {
    const schedule = await WorkSchedule.findOne({ _id: req.params.id, active: true });
    if (!schedule) throw new AppError('Schedule not found', 404);
    const before = schedule.toObject();
    schedule.set(req.body);
    await schedule.save();
    await recordAudit(req, {
      action: 'schedule.update',
      entity: { type: 'WorkSchedule', id: schedule._id, label: schedule.name },
      before,
      after: schedule.toObject(),
    });
    res.json({
      success: true,
      message: 'Schedule saved. It applies from the next clock-in.',
      schedule,
    });
  } catch (error) {
    respondWithError(res, error, 'Update schedule');
  }
};

export const archiveSchedule: RequestHandler = async (req, res) => {
  try {
    const id = req.params.id;
    const inUse =
      (await Staff.exists({ schedule: id, status: { $ne: 'terminated' } })) ||
      (await Department.exists({ schedule: id }));
    if (inUse) {
      throw new AppError(
        'People or departments still use this schedule. Move them first.',
      );
    }
    const schedule = await WorkSchedule.findOneAndUpdate(
      { _id: id, active: true },
      { active: false },
      { new: true },
    );
    if (!schedule) throw new AppError('Schedule not found', 404);
    await recordAudit(req, {
      action: 'schedule.archive',
      entity: { type: 'WorkSchedule', id: schedule._id, label: schedule.name },
      before: { active: true },
      after: { active: false },
    });
    res.json({ success: true, message: 'Schedule removed' });
  } catch (error) {
    respondWithError(res, error, 'Archive schedule');
  }
};

export const assignSchedule: RequestHandler = async (req, res) => {
  try {
    const { target, id, scheduleId } = req.body as {
      target: 'staff' | 'department';
      id: string;
      scheduleId: string | null;
    };
    if (scheduleId && !(await WorkSchedule.exists({ _id: scheduleId, active: true }))) {
      throw new AppError('Schedule not found', 404);
    }
    const Model = target === 'staff' ? Staff : Department;
    const doc = await (Model as typeof Department).findById(id).select('name schedule');
    if (!doc)
      throw new AppError(
        target === 'staff' ? 'Staff not found' : 'Department not found',
        404,
      );
    const before = { schedule: doc.schedule ? String(doc.schedule) : null };
    await (Model as typeof Department).updateOne({ _id: id }, { schedule: scheduleId });
    await recordAudit(req, {
      action: 'schedule.assign',
      entity: { type: target === 'staff' ? 'Staff' : 'Department', id, label: doc.name },
      before,
      after: { schedule: scheduleId },
    });
    res.json({
      success: true,
      message: scheduleId ? 'Schedule assigned' : 'Back to the default',
    });
  } catch (error) {
    respondWithError(res, error, 'Assign schedule');
  }
};

// ===================== holidays =====================

export const listHolidays: RequestHandler = async (req, res) => {
  try {
    const year = Number(req.query.year) || workDateOf(new Date()).getUTCFullYear();
    const holidays = await Holiday.find({
      date: {
        $gte: new Date(Date.UTC(year, 0, 1)),
        $lt: new Date(Date.UTC(year + 1, 0, 1)),
      },
    })
      .sort({ date: 1 })
      .lean();
    res.json({ success: true, year, holidays });
  } catch (error) {
    respondWithError(res, error, 'List holidays');
  }
};

export const createHoliday: RequestHandler = async (req, res) => {
  try {
    const { holiday, excused, locked } = await addHoliday(
      req,
      req.body.date,
      req.body.name,
    );
    res.status(201).json({
      success: true,
      message:
        excused || locked
          ? `Holiday added. ${excused} absence${excused === 1 ? '' : 's'} cleared${locked ? `; ${locked} kept because that month’s payroll is done` : ''}.`
          : 'Holiday added',
      holiday,
    });
  } catch (error) {
    respondWithError(res, error, 'Add holiday', 'There’s already a holiday on that day');
  }
};

export const renameHoliday: RequestHandler = async (req, res) => {
  try {
    const holiday = await Holiday.findById(req.params.id);
    if (!holiday) throw new AppError('Holiday not found', 404);
    const before = { name: holiday.name };
    holiday.name = req.body.name;
    await holiday.save();
    await recordAudit(req, {
      action: 'holiday.update',
      entity: { type: 'Holiday', id: holiday._id, label: holiday.name },
      before,
      after: { name: holiday.name },
    });
    res.json({ success: true, message: 'Holiday renamed' });
  } catch (error) {
    respondWithError(res, error, 'Rename holiday');
  }
};

// Removing a holiday doesn't bring back absences already cleared for it.
export const deleteHoliday: RequestHandler = async (req, res) => {
  try {
    const holiday = await Holiday.findByIdAndDelete(req.params.id);
    if (!holiday) throw new AppError('Holiday not found', 404);
    await recordAudit(req, {
      action: 'holiday.delete',
      entity: { type: 'Holiday', id: holiday._id, label: holiday.name },
      before: { date: holiday.date, name: holiday.name },
    });
    res.json({ success: true, message: 'Holiday removed' });
  } catch (error) {
    respondWithError(res, error, 'Delete holiday');
  }
};

export const seedHolidays: RequestHandler = async (req, res) => {
  try {
    const added = await seedNigerianHolidays(req, req.body.year);
    res.status(201).json({
      success: true,
      added,
      message: added.length
        ? `Added ${added.length} holidays for ${req.body.year}. Add Eid and Mawlid when the government announces them.`
        : `${req.body.year}’s fixed holidays are already in the calendar`,
    });
  } catch (error) {
    respondWithError(res, error, 'Seed holidays');
  }
};

// ===================== kiosks =====================

export const listKiosks: RequestHandler = async (_req, res) => {
  try {
    const kiosks = await Kiosk.find({ active: true }).sort({ createdAt: -1 }).lean();
    res.json({ success: true, kiosks });
  } catch (error) {
    respondWithError(res, error, 'List kiosks');
  }
};

export const createKioskHandler: RequestHandler = async (req, res) => {
  try {
    const { kiosk, token } = await createKiosk(req.body.name, me(req));
    await recordAudit(req, {
      action: 'kiosk.create',
      entity: { type: 'Kiosk', id: kiosk._id, label: kiosk.name },
    });
    res.status(201).json({
      success: true,
      message:
        'Kiosk added. Open the link on the reception device; it’s shown only once.',
      kiosk: { _id: kiosk._id, name: kiosk.name },
      token,
    });
  } catch (error) {
    respondWithError(res, error, 'Create kiosk');
  }
};

export const revokeKiosk: RequestHandler = async (req, res) => {
  try {
    const kiosk = await Kiosk.findOneAndUpdate(
      { _id: req.params.id, active: true },
      { active: false, revokedAt: new Date() },
      { new: true },
    );
    if (!kiosk) throw new AppError('Kiosk not found', 404);
    await recordAudit(req, {
      action: 'kiosk.revoke',
      entity: { type: 'Kiosk', id: kiosk._id, label: kiosk.name },
      before: { active: true },
      after: { active: false },
    });
    res.json({ success: true, message: 'Kiosk switched off' });
  } catch (error) {
    respondWithError(res, error, 'Revoke kiosk');
  }
};

/** GET /api/kiosk/code, authenticated by the device's X-Kiosk-Token. */
export const kioskCode: RequestHandler = async (req, res) => {
  try {
    const kiosk = await kioskFromToken(req.get('x-kiosk-token'));
    if (!kiosk) {
      return res.status(401).json({
        success: false,
        message: 'This kiosk link isn’t valid any more. Ask HR for a new one.',
      });
    }
    const now = new Date();
    if (!kiosk.lastSeenAt || now.getTime() - kiosk.lastSeenAt.getTime() > 60_000) {
      await Kiosk.updateOne({ _id: kiosk._id }, { lastSeenAt: now });
    }
    res.json({
      success: true,
      name: kiosk.name,
      stepSeconds: STEP_SECONDS,
      ...currentCode(String(kiosk._id), now),
    });
  } catch (error) {
    respondWithError(res, error, 'Kiosk code');
  }
};

// ===================== corrections =====================

export const createCorrection: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    const { date, clockIn, clockOut, reason } = req.body as {
      date: Date;
      clockIn?: string;
      clockOut?: string;
      reason: string;
    };
    const today = workDateOf(new Date());
    const { attendance } = await getSettings();
    if (date > today) throw new AppError('You can only correct a day that has happened');
    if (date < addDays(today, -attendance.correctionWindowDays)) {
      throw new AppError(
        `You can correct the last ${attendance.correctionWindowDays} days. Ask HR about older days.`,
      );
    }
    const plan = await planFor(staffId, date);
    if (plan.kind !== 'work') {
      throw new AppError(
        plan.kind === 'holiday'
          ? `That day was ${plan.holiday!.name}.`
          : 'That was a rest day in your schedule.',
      );
    }
    const record = await Attendance.findOne({ staff: staffId, date }).lean();
    if (record?.status === 'leave')
      throw new AppError('You were on approved leave that day.');
    if (await isMonthLocked(staffId, date)) throw new AppError(lockedMessage(date), 409);
    if (await AttendanceCorrection.exists({ staff: staffId, date, status: 'pending' })) {
      throw new AppError(
        'You already asked to correct that day. Wait for a decision or cancel it.',
        409,
      );
    }
    const correction = await AttendanceCorrection.create({
      staff: staffId,
      date,
      clockIn,
      clockOut,
      reason,
    });
    await recordAudit(req, {
      action: 'attendance.correction_request',
      entity: {
        type: 'AttendanceCorrection',
        id: correction._id,
        label: date.toISOString().slice(0, 10),
      },
      after: { date, clockIn, clockOut },
    });
    res.status(201).json({ success: true, message: 'Sent for approval', correction });
  } catch (error) {
    respondWithError(res, error, 'Create correction');
  }
};

export const myCorrections: RequestHandler = async (req, res) => {
  try {
    const corrections = await AttendanceCorrection.find({ staff: req.staff!.id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    res.json({ success: true, corrections });
  } catch (error) {
    respondWithError(res, error, 'My corrections');
  }
};

export const cancelCorrection: RequestHandler = async (req, res) => {
  try {
    const correction = await AttendanceCorrection.findOneAndUpdate(
      { _id: req.params.id, staff: req.staff!.id, status: 'pending' },
      { status: 'cancelled' },
      { new: true },
    );
    if (!correction) throw new AppError('No pending request to cancel', 404);
    await recordAudit(req, {
      action: 'attendance.correction_cancel',
      entity: { type: 'AttendanceCorrection', id: correction._id },
      before: { status: 'pending' },
      after: { status: 'cancelled' },
    });
    res.json({ success: true, message: 'Request cancelled' });
  } catch (error) {
    respondWithError(res, error, 'Cancel correction');
  }
};

const ensureApprover = async (req: Request) => {
  if (isHr(req)) return;
  if (req.staff!.role !== 'manager') {
    throw new AppError('Only team leads and HR can review these', 403);
  }
};

export const listCorrections: RequestHandler = async (req, res) => {
  try {
    await ensureApprover(req);
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    const corrections = await AttendanceCorrection.find({
      ...(await approverScope(req)),
      ...(status === 'all' ? {} : { status }),
    })
      .sort({ createdAt: status === 'pending' ? 1 : -1 })
      .limit(100)
      .populate('staff', 'name email')
      .lean();
    // What the day looks like now, for the reviewer
    const records = corrections.length
      ? await Attendance.find({
          $or: corrections.map((c) => ({
            staff: (c.staff as { _id: unknown })._id,
            date: c.date,
          })),
        })
          .select('staff date status clockInTime clockOutTime')
          .lean()
      : [];
    const recordOf = new Map(
      records.map((r) => [`${r.staff}:${r.date.toISOString()}`, r]),
    );
    res.json({
      success: true,
      corrections: corrections.map((c) => ({
        ...c,
        current:
          recordOf.get(`${(c.staff as { _id: unknown })._id}:${c.date.toISOString()}`) ??
          null,
      })),
    });
  } catch (error) {
    respondWithError(res, error, 'List corrections');
  }
};

export const decideCorrectionHandler: RequestHandler = async (req, res) => {
  try {
    const correction = await decideCorrection(
      req,
      String(req.params.id),
      req.body.decision,
      req.body.note,
    );
    res.json({
      success: true,
      message:
        req.body.decision === 'approved'
          ? 'Correction approved. The day is updated.'
          : 'Correction rejected',
      correction,
    });
  } catch (error) {
    respondWithError(res, error, 'Decide correction');
  }
};

// ===================== overtime =====================

export const listOvertime: RequestHandler = async (req, res) => {
  try {
    await ensureApprover(req);
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    const filter: Record<string, unknown> = {
      ...(await approverScope(req)),
      overtimeMinutes: { $gt: 0 },
    };
    if (status !== 'all') filter.overtimeStatus = status;
    const month = parseMonthKey(req.query.month);
    if (month) filter.date = { $gte: month.start, $lte: month.end };
    const items = await Attendance.find(filter)
      .select(
        'staff date clockInTime clockOutTime scheduledEnd overtimeMinutes overtimeStatus overtimeReviewedBy',
      )
      .populate('staff', 'name email')
      .sort({ date: status === 'pending' ? 1 : -1 })
      .limit(200)
      .lean();
    res.json({ success: true, overtime: items });
  } catch (error) {
    respondWithError(res, error, 'List overtime');
  }
};

export const decideOvertime: RequestHandler = async (req, res) => {
  try {
    const record = await Attendance.findById(req.params.attendanceId);
    if (!record || !record.overtimeMinutes || record.overtimeStatus !== 'pending') {
      throw new AppError('No overtime waiting on that day', 404);
    }
    if (!(await canApproveFor(req, record.staff))) {
      throw new AppError(
        'You can only decide overtime for people who report to you',
        403,
      );
    }
    record.overtimeStatus = req.body.decision;
    record.set('overtimeReviewedBy', me(req));
    await record.save();
    await recordAudit(req, {
      action: `attendance.overtime_${req.body.decision === 'approved' ? 'approve' : 'reject'}`,
      entity: {
        type: 'Attendance',
        id: record._id,
        label: record.date.toISOString().slice(0, 10),
      },
      before: { overtimeStatus: 'pending' },
      after: {
        overtimeStatus: record.overtimeStatus,
        overtimeMinutes: record.overtimeMinutes,
      },
      meta: { staff: String(record.staff), note: req.body.note ?? null },
    });
    res.json({
      success: true,
      message:
        req.body.decision === 'approved' ? 'Overtime approved' : 'Overtime rejected',
    });
  } catch (error) {
    respondWithError(res, error, 'Decide overtime');
  }
};

// ===================== timesheets =====================

const TIMESHEET_TYPES = ['contract', 'part_time'];

const ensureTimesheetUser = async (staffId: string) => {
  const s = await Staff.findById(staffId).select('employmentType').lean();
  if (!s || !TIMESHEET_TYPES.includes(s.employmentType ?? '')) {
    throw new AppError('Timesheets are for contract and part-time staff', 403);
  }
};

const total = (entries: Array<{ hours: number }>) =>
  Math.round(entries.reduce((sum, e) => sum + e.hours, 0) * 100) / 100;

export const myTimesheet: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    await ensureTimesheetUser(staffId);
    const weekStart = weekStartOf(
      parseWorkDate(req.query.week) ?? workDateOf(new Date()),
    );
    const sheet = await Timesheet.findOne({ staff: staffId, weekStart }).lean();
    if (sheet) return res.json({ success: true, timesheet: sheet });

    // Not started: suggest hours from that week's clock-ins
    const records = await Attendance.find({
      staff: staffId,
      date: { $gte: weekStart, $lt: addDays(weekStart, 7) },
      workedHours: { $gt: 0 },
    })
      .select('date workedHours')
      .lean();
    const entries = records
      .map((r) => ({ date: r.date, hours: r.workedHours, note: '' }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    res.json({
      success: true,
      timesheet: { weekStart, entries, totalHours: total(entries), status: 'new' },
    });
  } catch (error) {
    respondWithError(res, error, 'My timesheet');
  }
};

export const saveMyTimesheet: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    await ensureTimesheetUser(staffId);
    const { weekStart, entries, submit } = req.body as {
      weekStart: Date;
      entries: Array<{ date: Date; hours: number; note?: string | null }>;
      submit: boolean;
    };
    if (weekStartOf(weekStart).getTime() !== weekStart.getTime()) {
      throw new AppError('A timesheet week starts on a Monday');
    }
    const today = workDateOf(new Date());
    const end = addDays(weekStart, 7);
    const seen = new Set<number>();
    for (const e of entries) {
      if (e.date < weekStart || e.date >= end)
        throw new AppError('Every day must be in that week');
      if (e.date > today)
        throw new AppError('You can’t log hours for a day that hasn’t happened');
      if (seen.has(e.date.getTime())) throw new AppError('Each day can appear once');
      seen.add(e.date.getTime());
    }
    if (submit && entries.every((e) => e.hours === 0)) {
      throw new AppError('Add your hours before submitting');
    }
    const existing = await Timesheet.findOne({ staff: staffId, weekStart });
    if (existing && !['draft', 'rejected'].includes(existing.status)) {
      throw new AppError(
        existing.status === 'approved'
          ? 'This week is approved and can’t change'
          : 'This week is waiting for approval',
        409,
      );
    }
    const sheet = existing ?? new Timesheet({ staff: staffId, weekStart });
    sheet.set({
      entries: entries
        .map((e) => ({ date: e.date, hours: e.hours, note: e.note ?? undefined }))
        .sort((a, b) => a.date.getTime() - b.date.getTime()),
      totalHours: total(entries),
      status: submit ? 'submitted' : 'draft',
      submittedAt: submit ? new Date() : undefined,
    });
    await sheet.save();
    if (submit) {
      await recordAudit(req, {
        action: 'timesheet.submit',
        entity: {
          type: 'Timesheet',
          id: sheet._id,
          label: weekStart.toISOString().slice(0, 10),
        },
        after: { totalHours: sheet.totalHours },
      });
    }
    res.json({
      success: true,
      message: submit ? 'Sent for approval' : 'Draft saved',
      timesheet: sheet,
    });
  } catch (error) {
    respondWithError(
      res,
      error,
      'Save timesheet',
      'You already have a timesheet for that week',
    );
  }
};

export const listTimesheets: RequestHandler = async (req, res) => {
  try {
    await ensureApprover(req);
    const status = typeof req.query.status === 'string' ? req.query.status : 'submitted';
    const sheets = await Timesheet.find({
      ...(await approverScope(req)),
      ...(status === 'all' ? { status: { $ne: 'draft' } } : { status }),
    })
      .sort({ weekStart: -1 })
      .limit(100)
      .populate('staff', 'name email employmentType')
      .lean();
    res.json({ success: true, timesheets: sheets });
  } catch (error) {
    respondWithError(res, error, 'List timesheets');
  }
};

export const decideTimesheet: RequestHandler = async (req, res) => {
  try {
    const sheet = await Timesheet.findOne({ _id: req.params.id, status: 'submitted' });
    if (!sheet) throw new AppError('This timesheet isn’t waiting for approval', 404);
    if (!(await canApproveFor(req, sheet.staff))) {
      throw new AppError(
        'You can only decide timesheets for people who report to you',
        403,
      );
    }
    sheet.set({
      status: req.body.decision,
      reviewedBy: me(req),
      reviewedAt: new Date(),
      reviewNote: req.body.note ?? undefined,
    });
    await sheet.save();
    await recordAudit(req, {
      action: `timesheet.${req.body.decision === 'approved' ? 'approve' : 'reject'}`,
      entity: {
        type: 'Timesheet',
        id: sheet._id,
        label: sheet.weekStart.toISOString().slice(0, 10),
      },
      before: { status: 'submitted' },
      after: {
        status: sheet.status,
        totalHours: sheet.totalHours,
        reviewNote: sheet.reviewNote,
      },
      meta: { staff: String(sheet.staff) },
    });
    res.json({
      success: true,
      message:
        req.body.decision === 'approved' ? 'Timesheet approved' : 'Timesheet sent back',
    });
  } catch (error) {
    respondWithError(res, error, 'Decide timesheet');
  }
};

// ===================== approvals summary =====================

/** Counts waiting for this person to decide (team lead or HR). */
export const approvalsSummary: RequestHandler = async (req, res) => {
  try {
    if (!isHr(req) && req.staff!.role !== 'manager') {
      return res.json({ success: true, corrections: 0, overtime: 0, timesheets: 0 });
    }
    const scope = await approverScope(req);
    const [corrections, overtime, timesheets] = await Promise.all([
      AttendanceCorrection.countDocuments({ ...scope, status: 'pending' }),
      Attendance.countDocuments({ ...scope, overtimeStatus: 'pending' }),
      Timesheet.countDocuments({ ...scope, status: 'submitted' }),
    ]);
    res.json({ success: true, corrections, overtime, timesheets });
  } catch (error) {
    respondWithError(res, error, 'Approvals summary');
  }
};
