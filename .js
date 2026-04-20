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
    lateStart.setUTCHours(8, 15, 0, 0); // 09:15 Lagos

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
    const status = now >= lateStart ? 'late' : 'pending';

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
