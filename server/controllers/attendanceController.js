import ExcelJS from 'exceljs';
import Attendance from '../models/Attendance.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';
import { OFFICE_LOCATION } from '../config/location.js';
import { getDistanceInMeters } from '../utils/getDistance.js';

// helper: get today's midnight date object
// 🕒 Utility: returns today's date (UTC midnight)
const getLagosNow = () => {
  return new Date();
};

export const clockIn = async (req, res) => {
  try {
    const staffId = req.staff.id;
    const { lat, lng, accuracy } = req.body;

    const now = getLagosNow();

    const startOfDay = new Date(now);
    startOfDay.setUTCHours(0, 0, 0, 0);

    // 🔒 Validate location input
    if (lat == null || lng == null) {
      return res.status(400).json({
        success: false,
        message: 'Location required to clock in',
      });
    }

    // 📍 Distance check
    const distance = getDistanceInMeters(
      lat,
      lng,
      OFFICE_LOCATION.lat,
      OFFICE_LOCATION.lng,
    );

    const isLocationValid = distance <= OFFICE_LOCATION.radiusMeters;

    if (!isLocationValid) {
      return res.status(403).json({
        success: false,
        message: 'You are outside the allowed work location',
        distance,
      });
    }

    // ⏰ Time windows (Lagos time — values are UTC)
    const clockInOpens = new Date(startOfDay);
    clockInOpens.setUTCHours(7, 30, 0, 0); // 08:30 Lagos

    const lateStart = new Date(startOfDay);
    lateStart.setUTCHours(8, 15, 0, 0); // 09:15 Lagos (UTC+1) [BUG-02: was 20:15]

    // ⛔ Too early
    if (now < clockInOpens) {
      return res.status(400).json({
        success: false,
        message: 'Clock-in opens at 8:30 AM.',
      });
    }

    // 🗓️ Weekend handling
    const day = now.getDay();
    if (day === 0 || day === 6) {
      const weekendRecord = await Attendance.findOneAndUpdate(
        { staff: staffId, date: startOfDay },
        {
          $set: {
            staff: staffId,
            date: startOfDay,
            status: 'weekend',
          },
        },
        { new: true, upsert: true },
      );

      return res.status(200).json({
        success: true,
        message: 'Weekend recorded.',
        attendance: weekendRecord,
        state: {
          canClockIn: false,
          canClockOut: false,
          status: 'weekend',
        },
      });
    }

    // 🔎 Duplicate check — must come before the upsert
    const existing = await Attendance.findOne({
      staff: staffId,
      date: startOfDay,
    });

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

    // 🟡 Resolve status from time window
    // On time: 08:30–09:14  |  Late: 09:15 onwards
    const status = now >= lateStart ? 'late' : 'present';

    const attendance = await Attendance.findOneAndUpdate(
      { staff: staffId, date: startOfDay },
      {
        $setOnInsert: {
          staff: staffId,
          date: startOfDay,
          status,
          clockInTime: now,
          location: { lat, lng, accuracy },
          isLocationValid,
        },
      },
      { new: true, upsert: true },
    );

    // 💸 Salary deduction for late arrivals
    if (status === 'late') {
      await handleSalaryDeduction(staffId, startOfDay, 500, 'Late arrival');
    }

    const state = {
      status: attendance.status,
      clockInTime: attendance.clockInTime,
      clockOutTime: attendance.clockOutTime,
      canClockIn: !attendance.clockInTime,
      canClockOut: !!attendance.clockInTime && !attendance.clockOutTime,
    };

    const message =
      status === 'late'
        ? 'Clock-in recorded. Marked as late.'
        : 'Clock-in recorded successfully.';

    return res.status(201).json({
      success: true,
      message,
      attendance,
      state,
    });
  } catch (error) {
    console.error('❌ Clock-in error:', error);

    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Attendance already recorded for today.',
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

// 🕔 Clock-Out
export const clockOut = async (req, res) => {
  try {
    const staffId = req.staff.id;

    const now = getLagosNow();

    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(now);
    endOfDay.setHours(18, 59, 59, 999);

    const attendance = await Attendance.findOne({
      staff: staffId,
      date: {
        $gte: startOfDay,
        $lte: endOfDay,
      },
    });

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

    // ⏱️ Calculate worked hours
    const ms = now.getTime() - attendance.clockInTime.getTime();
    const hours = ms / (1000 * 60 * 60);
    attendance.workedHours = Math.round(hours * 100) / 100;

    await attendance.save();

    const state = {
      status: attendance.status,
      clockInTime: attendance.clockInTime,
      clockOutTime: attendance.clockOutTime,
      canClockIn: !attendance.clockInTime,
      canClockOut: !!attendance.clockInTime && !attendance.clockOutTime,
    };
    return res.status(200).json({
      success: true,
      message: 'Clock-out recorded',
      attendance,
      state,
    });
  } catch (error) {
    console.error('❌ Clock-out error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

export const getTodayAttendance = async (req, res) => {
  try {
    const staffId = req.staff.id;
    const now = new Date();

    // 1. Normalize Day boundaries to UTC Midnight
    const startOfDay = new Date(now);
    startOfDay.setUTCHours(0, 0, 0, 0);

    const endOfDay = new Date(now);
    endOfDay.setUTCHours(23, 59, 59, 999);

    // 2. Weekend Check (using UTC day)
    const day = now.getUTCDay();
    if (day === 0 || day === 6) {
      return res.json({
        status: 'weekend',
        canClockIn: false,
        canClockOut: false,
      });
    }

    const attendance = await Attendance.findOne({
      staff: staffId,
      date: { $gte: startOfDay, $lte: endOfDay },
    });

    // 3. Logic for "No record yet"
    if (!attendance) {
      // Define 8:30 AM Lagos as 07:30 UTC
      const start = new Date(startOfDay);
      start.setUTCHours(7, 30, 0, 0);

      // Define 9:30 AM Lagos as 08:30 UTC
      const lateEnd = new Date(startOfDay);
      lateEnd.setUTCHours(8, 30, 0, 0);

      return res.json({
        status: 'none',
        // Now the button appears exactly at 8:30 AM Lagos time
        canClockIn: now >= start && now <= lateEnd,
        canClockOut: false,
      });
    }

    // 4. Handle Existing Records
    if (attendance.status === 'absent') {
      return res.json({
        status: 'absent',
        canClockIn: false,
        canClockOut: false,
      });
    }

    // Allow clock out if they haven't yet
    if (attendance.clockInTime && !attendance.clockOutTime) {
      return res.json({
        status: attendance.status,
        canClockIn: false,
        canClockOut: true,
      });
    }

    return res.json({
      status: 'completed',
      canClockIn: false,
      canClockOut: false,
    });
  } catch (error) {
    console.error('❌ Attendance state error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ✅ Get all attendance records for a specific staff (the logged-in user)
export const getMyAttendance = async (req, res) => {
  try {
    const staffId = req.staff.id; // from your auth middleware (decoded JWT)
    const { month, year } = req.query;

    const filter = { staff: staffId };

    // Optional filtering by month/year
    if (month && year) {
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0, 23, 59, 59, 999);
      filter.date = { $gte: start, $lte: end };
    }

    const records = await Attendance.find(filter)
      .sort({ date: -1 })
      .select('date status clockInTime clockOutTime workedHours');

    if (!records.length) {
      return res.status(404).json({
        success: false,
        message: 'No attendance records found',
        attendances: [],
      });
    }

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
export const getAllAttendances = async (req, res) => {
  try {
    const { staffId, month, year, status, date } = req.query;
    const filter = {};

    // Filter by staff
    if (staffId) filter.staff = staffId;

    // Filter by status (present, absent, pending)
    if (status) filter.status = status;

    // 🔹 Filter by a specific date (overrides month/year if provided)
    if (date) {
      const targetDate = new Date(date);
      const start = new Date(targetDate.setHours(0, 0, 0, 0));
      const end = new Date(targetDate.setHours(23, 59, 59, 999));
      filter.date = { $gte: start, $lte: end };
    }
    // 🔹 Filter by month and year (if no single date filter)
    else if (month && year) {
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0, 23, 59, 59, 999);
      filter.date = { $gte: start, $lte: end };
    }

    // Fetch all attendance records
    const attendances = await Attendance.find(filter)
      .populate('staff', 'name email department role')
      .sort({ date: -1 });

    return res.status(200).json({
      success: true,
      count: attendances.length,
      attendances,
    });
  } catch (error) {
    console.error('❌ Get all attendances error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error fetching attendances',
    });
  }
};

export const exportFilteredAttendance = async (req, res) => {
  try {
    const { staffId, month, year, status, date } = req.query;
    const filter = {};

    // Filter by staff
    if (staffId) filter.staff = staffId;

    // Filter by status (present, absent, pending)
    if (status) filter.status = status;

    // Filter by date
    if (date) {
      const targetDate = new Date(date);
      const start = new Date(targetDate.setHours(0, 0, 0, 0));
      const end = new Date(targetDate.setHours(23, 59, 59, 999));
      filter.date = { $gte: start, $lte: end };
    }
    // Filter by month & year
    else if (month && year) {
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0, 23, 59, 59, 999);
      filter.date = { $gte: start, $lte: end };
    }

    // Fetch all attendance matching filters
    const records = await Attendance.find(filter)
      .populate('staff', 'name email department')
      .sort({ date: -1 });

    if (!records.length) {
      return res.status(404).json({
        success: false,
        message: 'No attendance records found for this filter.',
      });
    }

    // Create Excel workbook
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Attendance Records');

    worksheet.columns = [
      { header: 'Staff Name', key: 'name', width: 25 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Department', key: 'department', width: 20 },
      { header: 'Date', key: 'date', width: 15 },
      { header: 'Clock In', key: 'clockInTime', width: 15 },
      { header: 'Clock Out', key: 'clockOutTime', width: 15 },
      { header: 'Status', key: 'status', width: 15 },
    ];

    records.forEach((record) => {
      worksheet.addRow({
        name: record.staff?.name || 'N/A',
        email: record.staff?.email || '',
        department: record.staff?.department || '',
        date: record.date
          ? new Date(record.date).toLocaleDateString('en-NG', {
              timeZone: 'Africa/Lagos',
            })
          : '',
        clockInTime: record.clockInTime
          ? new Date(record.clockInTime).toLocaleTimeString('en-NG', {
              timeZone: 'Africa/Lagos',
              hour12: true,
            })
          : '',
        clockOutTime: record.clockOutTime
          ? new Date(record.clockOutTime).toLocaleTimeString('en-NG', {
              timeZone: 'Africa/Lagos',
              hour12: true,
            })
          : '',
        status: record.status || '',
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `attendance_export_${
      new Date().toISOString().split('T')[0]
    }.xlsx`;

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
