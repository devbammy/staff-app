import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import ExcelJS from 'exceljs';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { DEDUCTION_REASONS } from '../config/attendancePolicy.js';
import { clockTime, getSettings } from '../services/settingsService.js';
import type { Settings } from '../validation/settingsSchemas.js';
import { getDistanceInMeters } from '../utils/getDistance.js';
import {
  LAGOS_TZ,
  isWeekendWorkDate,
  lagosTimeOn,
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

const at = (workDate: Date, hhmm: string) => {
  const { hours, minutes } = clockTime(hhmm);
  return lagosTimeOn(workDate, hours, minutes);
};

/** Today's clock-in window as instants, from HR settings. [BUG-09] */
const windowFor = (workDate: Date, a: Settings['attendance']) => ({
  opens: at(workDate, a.clockInOpens),
  late: at(workDate, a.lateAfter),
  closes: at(workDate, a.clockInCloses),
});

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

export const clockIn: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;
    const { lat, lng, accuracy } = req.body ?? {};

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

    // 🗓️ Weekend: no clock-in needed
    if (isWeekendWorkDate(today)) {
      const weekendRecord = await Attendance.findOneAndUpdate(
        { staff: staffId, date: today },
        { $setOnInsert: { staff: staffId, date: today, status: 'weekend' } },
        { new: true, upsert: true },
      );

      return res.status(200).json({
        success: true,
        message: 'Weekend recorded.',
        attendance: weekendRecord,
        state: { canClockIn: false, canClockOut: false, status: 'weekend' },
      });
    }

    // 🔒 Validate location input
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({
        success: false,
        message: 'Location required to clock in',
      });
    }

    // 📍 Distance check (client-supplied; see SEC-12)
    // Any configured office counts (multi-site) [Phase 2 settings]
    const { office, distance } = nearestOffice(lat, lng, settings.offices);
    const isLocationValid = distance <= office.radiusMeters;

    if (!isLocationValid) {
      return res.status(403).json({
        success: false,
        message: 'You are outside the allowed work location',
        distance,
      });
    }

    // ⏰ Time window
    const window = windowFor(today, settings.attendance);

    if (now < window.opens) {
      return res.status(400).json({
        success: false,
        message: `Clock-in opens at ${fmt(clockTime(settings.attendance.clockInOpens))}.`,
      });
    }

    if (now >= window.closes) {
      return res.status(400).json({
        success: false,
        message: `Clock-in closed at ${fmt(clockTime(settings.attendance.clockInCloses))}.`,
      });
    }

    // 🔎 Duplicate check
    const existing = await Attendance.findOne({ staff: staffId, date: today });

    if (existing?.clockInTime) {
      return res.status(400).json({
        success: false,
        message: 'Attendance already recorded for today.',
      });
    }

    if (existing?.status === 'absent') {
      return res.status(400).json({
        success: false,
        message: 'Attendance closed. You were marked absent.',
      });
    }

    if (existing?.status === 'leave') {
      return res.status(400).json({
        success: false,
        message: 'You are on approved leave today.',
      });
    }

    const status = now >= window.late ? 'late' : 'present';

    // A pre-existing empty record (e.g. status 'pending') gets filled in;
    // otherwise a new one is created.
    const attendance = await Attendance.findOneAndUpdate(
      { staff: staffId, date: today, clockInTime: { $exists: false } },
      {
        $set: {
          status,
          clockInTime: now,
          location: { lat, lng, accuracy },
          isLocationValid,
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
    console.error('❌ Clock-in error:', error);

    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Attendance already recorded for today.',
      });
    }

    return res.status(500).json({ success: false, message: 'Server error' });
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

    attendance.clockOutTime = now;
    const hours = (now.getTime() - attendance.clockInTime.getTime()) / 3600000;
    attendance.workedHours = Math.round(hours * 100) / 100;
    await attendance.save();

    return res.status(200).json({
      success: true,
      message: 'Clock-out recorded',
      attendance,
      state: stateOf(attendance),
    });
  } catch (error) {
    console.error('❌ Clock-out error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * GET /api/attendance/policy: today's clock-in window and penalties, for any
 * signed-in user (drives the Day Ribbon on staff and admin screens).
 */
export const getAttendancePolicy: RequestHandler = async (_req, res) => {
  try {
    const now = new Date();
    const today = workDateOf(now);
    const { attendance: policy, offices, leave } = await getSettings();
    const window = windowFor(today, policy);
    res.status(200).json({
      success: true,
      workDate: today.toISOString().slice(0, 10),
      isWeekend: isWeekendWorkDate(today),
      now,
      window: {
        opensAt: window.opens,
        lateAt: window.late,
        closesAt: window.closes,
        absentAt: at(today, policy.absentJobAt),
      },
      times: {
        clockInOpens: policy.clockInOpens,
        lateAfter: policy.lateAfter,
        clockInCloses: policy.clockInCloses,
        absentJobAt: policy.absentJobAt,
      },
      penalties: policy.penalties,
      offices: offices.map(({ name, radiusMeters }) => ({ name, radiusMeters })),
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

    const { attendance: policy } = await getSettings();
    const window = windowFor(today, policy);
    const windowInfo = {
      opensAt: window.opens,
      lateAt: window.late,
      closesAt: window.closes,
      absentAt: at(today, policy.absentJobAt),
    };

    if (isWeekendWorkDate(today)) {
      return res.json({
        status: 'weekend',
        canClockIn: false,
        canClockOut: false,
        window: windowInfo,
      });
    }

    const attendance = await Attendance.findOne({ staff: staffId, date: today });

    // No clock-in yet: the button is live only inside the shared window
    if (!attendance || (!attendance.clockInTime && attendance.status === 'pending')) {
      return res.json({
        status: 'none',
        canClockIn: now >= window.opens && now < window.closes,
        canClockOut: false,
        window: windowInfo,
      });
    }

    if (['absent', 'leave'].includes(attendance.status)) {
      return res.json({
        status: attendance.status,
        canClockIn: false,
        canClockOut: false,
        window: windowInfo,
      });
    }

    if (attendance.clockInTime && !attendance.clockOutTime) {
      return res.json({
        status: attendance.status,
        canClockIn: false,
        canClockOut: true,
        window: windowInfo,
      });
    }

    return res.json({
      status: 'completed',
      canClockIn: false,
      canClockOut: false,
      window: windowInfo,
    });
  } catch (error) {
    console.error('❌ Attendance state error:', error);
    res.status(500).json({ message: 'Server error' });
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
      .select('date status clockInTime clockOutTime workedHours');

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
