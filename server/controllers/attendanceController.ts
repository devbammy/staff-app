import type { Request, RequestHandler } from 'express';
import { AppError, respondWithError } from '../lib/errors.js';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import ExcelJS from 'exceljs';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import Kiosk from '../models/Kiosk.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { DEDUCTION_REASONS } from '../config/attendancePolicy.js';
import { clockTime, getSettings } from '../services/settingsService.js';
import { type DayPlan, planFor } from '../services/scheduleService.js';
import { verifyKioskCode } from '../services/kioskService.js';
import { overtimeMinutes, workedHours } from '../services/attendanceService.js';
import type { Settings } from '../validation/settingsSchemas.js';
import { getDistanceInMeters } from '../utils/getDistance.js';
import { ipInNetworks } from '../lib/network.js';
import {
  LAGOS_TZ,
  monthBounds,
  parseWorkDate,
  workDateBounds,
  workDateOf,
} from '../lib/time.js';

interface ClockTime {
  hours: number;
  minutes: number;
}

const fmt = ({ hours, minutes }: ClockTime) =>
  `${((hours + 11) % 12) + 1}:${String(minutes).padStart(2, '0')} ${
    hours < 12 ? 'AM' : 'PM'
  }`;

/** Nearest configured office and whether the point is inside its geofence. */
const nearestOffice = (lat: number, lng: number, offices: Settings['offices']) =>
  offices
    .map((o) => ({ office: o, distance: getDistanceInMeters(lat, lng, o.lat, o.lng) }))
    .sort((x, y) => x.distance - y.distance)[0];

interface AttendanceState {
  status?: string | null;
  clockInTime?: Date | null;
  clockOutTime?: Date | null;
}

const stateOf = (attendance: AttendanceState) => ({
  status: attendance.status,
  clockInTime: attendance.clockInTime,
  clockOutTime: attendance.clockOutTime,
  canClockIn: !attendance.clockInTime,
  canClockOut: !!attendance.clockInTime && !attendance.clockOutTime,
});

const windowInfo = (plan: DayPlan) => ({
  opensAt: plan.window.opens,
  lateAt: plan.window.late,
  closesAt: plan.window.closes,
  absentAt: plan.window.absentAt,
  endsAt: plan.window.endsAt,
});

const dayInfo = (plan: DayPlan) => ({
  kind: plan.kind,
  mode: plan.mode,
  holiday: plan.holiday,
  schedule: plan.schedule.name,
});

const OFFICE_HINT = 'Clock in from the office, or scan the code at reception.';

/**
 * Show presence for an office day [SEC-12]. Returns the clock-in mode, or
 * throws an AppError explaining what's missing.
 */
const checkPresence = async (
  req: Request,
  settings: Settings,
): Promise<{
  mode: 'office' | 'kiosk';
  location?: object;
  isLocationValid?: boolean;
}> => {
  const { lat, lng, accuracy, kiosk } = req.body ?? {};
  if (kiosk) {
    await verifyKioskCode(kiosk);
    return { mode: 'kiosk' };
  }

  const { method, networks } = settings.clockIn;
  const hasLocation = typeof lat === 'number' && typeof lng === 'number';
  const inside = hasLocation
    ? (() => {
        const { office, distance } = nearestOffice(lat, lng, settings.offices);
        return distance <= office.radiusMeters;
      })()
    : false;
  const onNetwork = ipInNetworks(req.ip, networks);
  const location = hasLocation ? { lat, lng, accuracy } : undefined;

  if (method === 'location') {
    if (!hasLocation) throw new AppError('Location required to clock in');
    if (!inside) throw new AppError('You are outside the allowed work location', 403);
  } else if (method === 'network') {
    if (!onNetwork) {
      throw new AppError(`You’re not on the office network. ${OFFICE_HINT}`, 403);
    }
  } else if (method === 'location_or_network') {
    if (!inside && !onNetwork) {
      throw new AppError(
        hasLocation
          ? `You are outside the allowed work location. ${OFFICE_HINT}`
          : `Turn on location or connect to the office network. ${OFFICE_HINT}`,
        hasLocation ? 403 : 400,
      );
    }
  } else {
    if (!hasLocation) throw new AppError('Location required to clock in');
    if (!inside) throw new AppError('You are outside the allowed work location', 403);
    if (!onNetwork) {
      throw new AppError(`You’re not on the office network. ${OFFICE_HINT}`, 403);
    }
  }
  return { mode: 'office', location, isLocationValid: hasLocation ? inside : undefined };
};

export const clockIn: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    const now = new Date();
    const today = workDateOf(now);
    const settings = await getSettings();

    // Suspended staff aren't expected at work [3.1]
    if (await Staff.exists({ _id: staffId, employmentStage: 'suspended' })) {
      return res.status(403).json({
        success: false,
        message: 'Your employment is suspended, so clock-in is off. Contact HR.',
      });
    }

    const plan = await planFor(staffId, now);

    // Rest day or public holiday: nothing to clock [3.2]
    if (plan.kind !== 'work') {
      const status = plan.kind === 'holiday' ? 'holiday' : 'weekend';
      const record = await Attendance.findOneAndUpdate(
        { staff: staffId, date: today },
        { $setOnInsert: { staff: staffId, date: today, status } },
        { new: true, upsert: true },
      );
      return res.status(200).json({
        success: true,
        message:
          plan.kind === 'holiday'
            ? `Today is ${plan.holiday!.name}. No clock-in needed.`
            : 'Weekend recorded.',
        attendance: record,
        state: { canClockIn: false, canClockOut: false, status },
      });
    }

    // Where they are: remote days need nothing; office days need proof
    const presence =
      plan.mode === 'remote'
        ? { mode: 'remote' as const }
        : await checkPresence(req, settings);

    // ⏰ Time window (from their schedule)
    if (now < plan.window.opens) {
      return res.status(400).json({
        success: false,
        message: `Clock-in opens at ${fmt(clockTime(plan.times.clockInOpens))}.`,
      });
    }
    if (now >= plan.window.closes) {
      return res.status(400).json({
        success: false,
        message: `Clock-in closed at ${fmt(clockTime(plan.times.clockInCloses))}.`,
      });
    }

    // 🔎 Duplicate check
    const existing = await Attendance.findOne({ staff: staffId, date: today });
    if (existing?.clockInTime) {
      return res
        .status(400)
        .json({ success: false, message: 'Attendance already recorded for today.' });
    }
    if (existing?.status === 'absent') {
      return res
        .status(400)
        .json({ success: false, message: 'Attendance closed. You were marked absent.' });
    }
    if (existing?.status === 'leave') {
      return res
        .status(400)
        .json({ success: false, message: 'You are on approved leave today.' });
    }

    const status = now >= plan.window.late ? 'late' : 'present';

    // A pre-existing empty record (e.g. status 'pending') gets filled in;
    // otherwise a new one is created.
    const attendance = await Attendance.findOneAndUpdate(
      { staff: staffId, date: today, clockInTime: { $exists: false } },
      {
        $set: {
          status,
          clockInTime: now,
          mode: presence.mode,
          clientIp: req.ip,
          scheduledEnd: plan.window.endsAt,
          ...('location' in presence && presence.location
            ? { location: presence.location, isLocationValid: presence.isLocationValid }
            : {}),
        },
        $setOnInsert: { staff: staffId, date: today },
      },
      { new: true, upsert: true },
    );

    // 💸 Salary deduction for late arrivals
    if (status === 'late') {
      await handleSalaryDeduction(
        staffId,
        today,
        settings.attendance.penalties.late,
        DEDUCTION_REASONS.late,
      );
    }

    return res.status(201).json({
      success: true,
      message:
        status === 'late'
          ? 'Clock-in recorded. Marked as late.'
          : 'Clock-in recorded successfully.',
      attendance,
      state: stateOf(attendance),
    });
  } catch (error) {
    return respondWithError(
      res,
      error,
      'Clock-in',
      'Attendance already recorded for today.',
    );
  }
};

// 🕔 Clock-Out
export const clockOut: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    const now = new Date();
    const today = workDateOf(now);

    const attendance = await Attendance.findOne({ staff: staffId, date: today });

    if (!attendance) {
      return res.status(404).json({
        success: false,
        message: 'No attendance record for today',
      });
    }
    if (attendance.status === 'absent') {
      return res.status(400).json({
        success: false,
        message: 'Cannot clock out: marked absent',
      });
    }
    if (attendance.clockOutTime) {
      return res.status(400).json({
        success: false,
        message: 'Already clocked out today',
      });
    }
    if (!attendance.clockInTime) {
      return res.status(400).json({
        success: false,
        message: 'Cannot clock out without clocking in',
      });
    }

    const settings = await getSettings();
    const scheduledEnd =
      attendance.scheduledEnd ?? (await planFor(staffId, today)).window.endsAt;
    const overtime = overtimeMinutes(
      now,
      scheduledEnd,
      settings.attendance.overtimeMinMinutes,
    );
    attendance.set({
      clockOutTime: now,
      workedHours: workedHours(attendance.clockInTime, now),
      scheduledEnd,
      overtimeMinutes: overtime,
      overtimeStatus: overtime > 0 ? 'pending' : null,
    });
    await attendance.save();

    return res.status(200).json({
      success: true,
      message: overtime
        ? `Clock-out recorded, with ${overtime} minutes of overtime for your manager to approve.`
        : 'Clock-out recorded',
      attendance,
      state: stateOf(attendance),
    });
  } catch (error) {
    return respondWithError(res, error, 'Clock-out');
  }
};

/**
 * GET /api/attendance/policy: the signed-in person's day (work, rest or
 * holiday, office or remote) and clock-in window, plus penalties and leave
 * rules. Drives the Day Ribbon and the clock-in button.
 */
export const getAttendancePolicy: RequestHandler = async (req, res) => {
  try {
    const now = new Date();
    const today = workDateOf(now);
    const { attendance: policy, offices, leave, clockIn } = await getSettings();
    const [plan, kiosk] = await Promise.all([
      planFor(req.staff!.id, now),
      Kiosk.exists({ active: true }),
    ]);
    res.status(200).json({
      success: true,
      workDate: today.toISOString().slice(0, 10),
      isWeekend: plan.kind === 'rest',
      day: dayInfo(plan),
      now,
      window: windowInfo(plan),
      times: plan.times,
      penalties: policy.penalties,
      offices: offices.map(({ name, radiusMeters }) => ({ name, radiusMeters })),
      // Whether the device should send its location on an office day
      clockIn: {
        method: clockIn.method,
        needsLocation: plan.mode === 'office' && clockIn.method !== 'network',
        kiosk: Boolean(kiosk),
      },
      // Leave rules too, so the leave form can guide staff without admin access
      leave,
    });
  } catch (error) {
    respondWithError(res, error, 'Get attendance policy');
  }
};

export const getTodayAttendance: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    const now = new Date();
    const today = workDateOf(now);
    const plan = await planFor(staffId, now);
    const base = { window: windowInfo(plan), day: dayInfo(plan) };

    if (plan.kind !== 'work') {
      return res.json({
        status: plan.kind === 'holiday' ? 'holiday' : 'weekend',
        canClockIn: false,
        canClockOut: false,
        ...base,
      });
    }

    const attendance = await Attendance.findOne({ staff: staffId, date: today });

    // No clock-in yet: the button is live only inside their window
    if (!attendance || (!attendance.clockInTime && attendance.status === 'pending')) {
      return res.json({
        status: 'none',
        canClockIn: now >= plan.window.opens && now < plan.window.closes,
        canClockOut: false,
        ...base,
      });
    }

    if (['absent', 'leave', 'holiday', 'weekend'].includes(attendance.status)) {
      return res.json({
        status: attendance.status,
        canClockIn: false,
        canClockOut: false,
        ...base,
      });
    }

    if (attendance.clockInTime && !attendance.clockOutTime) {
      return res.json({
        status: attendance.status,
        canClockIn: false,
        canClockOut: true,
        mode: attendance.mode,
        ...base,
      });
    }

    return res.json({
      status: 'completed',
      canClockIn: false,
      canClockOut: false,
      mode: attendance.mode,
      overtimeMinutes: attendance.overtimeMinutes ?? 0,
      ...base,
    });
  } catch (error) {
    respondWithError(res, error, 'Attendance state');
  }
};

/**
 * Build a date filter from query params. Precedence: date → from/to → month/year.
 * All dates are 'YYYY-MM-DD' Lagos calendar days. Returns { error } if invalid.
 */
type DateRange = { $gte?: Date; $lte?: Date };
type Result<T> = { filter: T; error?: undefined } | { filter?: undefined; error: string };

interface AttendanceQuery {
  staffId?: unknown;
  status?: unknown;
  date?: unknown;
  from?: unknown;
  to?: unknown;
  month?: unknown;
  year?: unknown;
}

const buildDateFilter = ({
  date,
  from,
  to,
  month,
  year,
}: AttendanceQuery): Result<DateRange | null> => {
  if (date) {
    const d = parseWorkDate(date);
    if (!d) return { error: 'Invalid date' };
    const { start, end } = workDateBounds(d);
    return { filter: { $gte: start, $lte: end } };
  }

  if (from || to) {
    const filter: DateRange = {};
    if (from) {
      const f = parseWorkDate(from);
      if (!f) return { error: 'Invalid from date' };
      filter.$gte = f;
    }
    if (to) {
      const t = parseWorkDate(to);
      if (!t) return { error: 'Invalid to date' };
      filter.$lte = workDateBounds(t).end;
    }
    return { filter };
  }

  if (month && year) {
    const bounds = monthBounds(String(year), String(month));
    if (!bounds) return { error: 'Invalid month/year' };
    return { filter: { $gte: bounds.start, $lte: bounds.end } };
  }

  return { filter: null };
};

const buildAttendanceQuery = (
  query: AttendanceQuery,
): Result<Record<string, unknown>> => {
  const { staffId, status } = query;
  const filter: Record<string, unknown> = {};
  if (staffId) filter.staff = String(staffId);
  if (status) filter.status = String(status);

  const { filter: dateFilter, error } = buildDateFilter(query);
  if (error) return { error };
  if (dateFilter) filter.date = dateFilter;
  return { filter };
};

// ✅ Get all attendance records for the logged-in staff member
export const getMyAttendance: RequestHandler = async (req, res) => {
  try {
    const { month, year } = req.query;
    const filter: Record<string, unknown> = { staff: req.staff!.id };

    if (month && year) {
      const bounds = monthBounds(String(year), String(month));
      if (!bounds) {
        return res.status(400).json({ success: false, message: 'Invalid month/year' });
      }
      filter.date = { $gte: bounds.start, $lte: bounds.end };
    }

    const records = await Attendance.find(filter)
      .sort({ date: -1 })
      .select(
        'date status clockInTime clockOutTime workedHours mode autoClockedOut overtimeMinutes overtimeStatus corrected',
      );

    // Empty history is not an error [BUG-21]
    return res.status(200).json({
      success: true,
      count: records.length,
      attendances: records,
    });
  } catch (error) {
    console.error('❌ Get my attendance error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ✅ Admin: Get all attendance records (with optional filters)
// Supports staffId, status, date, from/to [BUG-22], month/year
export const getAllAttendances: RequestHandler = async (req, res) => {
  try {
    const { filter, error } = buildAttendanceQuery(req.query);
    if (error || !filter) {
      return res.status(400).json({ success: false, message: error });
    }

    const pagination = optionalPagination(req.query as Record<string, unknown>, {
      defaultLimit: 50,
      maxLimit: 500,
    });
    const { items: attendances, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Attendance.find(filter)
            .populate('staff', 'name email department role')
            .sort({ date: -1 }),
          pagination,
        ),
      () => Attendance.countDocuments(filter),
    );

    return res.status(200).json({
      success: true,
      count: meta?.total ?? attendances.length,
      attendances,
      ...(meta && { meta }),
    });
  } catch (error) {
    console.error('❌ Get all attendances error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error fetching attendances',
    });
  }
};

export const exportFilteredAttendance: RequestHandler = async (req, res) => {
  try {
    const { filter, error } = buildAttendanceQuery(req.query);
    if (error || !filter) {
      return res.status(400).json({ success: false, message: error });
    }

    const records = await Attendance.find(filter)
      .populate<{
        staff: {
          name?: string;
          email?: string;
          department?: { name?: string } | null;
        } | null;
      }>({
        path: 'staff',
        select: 'name email department',
        populate: { path: 'department', select: 'name' },
      })
      .sort({ date: -1 });

    if (!records.length) {
      return res.status(404).json({
        success: false,
        message: 'No attendance records found for this filter.',
      });
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Attendance Records');

    worksheet.columns = [
      { header: 'Staff Name', key: 'name', width: 25 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Department', key: 'department', width: 20 },
      { header: 'Date', key: 'date', width: 15 },
      { header: 'Clock In', key: 'clockInTime', width: 15 },
      { header: 'Clock Out', key: 'clockOutTime', width: 15 },
      { header: 'Worked Hours', key: 'workedHours', width: 14 },
      { header: 'Status', key: 'status', width: 15 },
    ];

    const time = (d?: Date | null) =>
      d
        ? new Date(d).toLocaleTimeString('en-NG', {
            timeZone: LAGOS_TZ,
            hour12: true,
          })
        : '';

    records.forEach((record) => {
      worksheet.addRow({
        name: record.staff?.name || 'N/A',
        email: record.staff?.email || '',
        department: record.staff?.department?.name || '',
        // Work dates are UTC-midnight of the Lagos day, so format in UTC
        date: record.date ? new Date(record.date).toISOString().slice(0, 10) : '',
        clockInTime: time(record.clockInTime),
        clockOutTime: time(record.clockOutTime),
        workedHours: record.workedHours || 0,
        status: record.status || '',
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `attendance_export_${new Date().toISOString().slice(0, 10)}.xlsx`;

    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.status(200).send(Buffer.from(buffer));
  } catch (error) {
    console.error('Export Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to export filtered attendance',
    });
  }
};
