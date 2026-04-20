export const clockIn = async (req, res) => {
  try {
    const staffId = req.staff.id;

    const now = getLagosNow();

    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    const day = now.getDay();

    // 🚫 WEEKENDS
    if (day === 0 || day === 6) {
      await Attendance.findOneAndUpdate(
        {
          staff: staffId,
          date: {
            $gte: startOfDay,
            $lte: endOfDay,
          },
        },
        {
          staff: staffId,
          date: startOfDay,
          status: 'weekend',
        },
        { upsert: true, new: true },
      );

      return res.status(400).json({
        success: false,
        message: 'Weekend — attendance not required.',
      });
    }

    // ⏰ Time windows (Lagos time)
    const start = new Date(startOfDay);
    start.setUTCHours(7, 30, 0, 0); // 08:30 Lagos

    const lateStart = new Date(startOfDay);
    lateStart.setUTCHours(8, 15, 0, 0); // 09:15 Lagos

    const lateEnd = new Date(startOfDay);
    lateEnd.setUTCHours(8, 30, 0, 0); // 09:30 Lagos

    // Already exists?
    // 🔎 Existing attendance check
    const existing = await Attendance.findOne({
      staff: staffId,
      date: {
        $gte: startOfDay,
        $lte: endOfDay,
      },
    });

    if (existing) {
      if (existing.status === 'absent') {
        return res.status(400).json({
          success: false,
          message: 'Attendance closed. You were marked absent.',
        });
      }

      return res.status(400).json({
        success: false,
        message: 'Attendance already recorded for today.',
      });
    }

    // ⛔ Before clock-in opens
    if (now < start) {
      return res.status(400).json({
        success: false,
        message: 'Clock-in opens at 8:30 AM.',
      });
    }

    // 🟡 LATE WINDOW
    if (now >= lateStart && now <= lateEnd) {
      const record = await Attendance.create({
        staff: staffId,
        date: startOfDay,
        clockInTime: now,
        status: 'late',
      });

      return res.status(201).json({
        success: true,
        message: 'Clock-in recorded. Marked as late.',
        attendance: record,
      });
    }

    // ❌ ABSENT (after late window)
    if (now > lateEnd) {
      const record = await Attendance.create({
        staff: staffId,
        date: startOfDay,
        status: 'absent',
      });

      await handleSalaryDeduction(staffId, startOfDay, 500, 'Absent');

      return res.status(400).json({
        success: false,
        message: 'Attendance closed. Marked absent.',
        attendance: record,
      });
    }

    // ✅ ON TIME
    const attendance = await Attendance.create({
      staff: staffId,
      date: startOfDay,
      clockInTime: now,
      status: 'pending',
    });

    return res.status(201).json({
      success: true,
      message: 'Clock-in recorded.',
      attendance,
    });
  } catch (error) {
    console.error('❌ Clock-in error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};
