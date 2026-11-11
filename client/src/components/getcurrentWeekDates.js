export const getCurrentWeekDates = () => {
  const today = new Date();
  const day = today.getDay(); // 0 (Sun) - 6 (Sat)

  // Make Monday the start
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(today);
  monday.setDate(today.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);
  friday.setHours(23, 59, 59, 999);

  return { monday, friday };
};

// Local calendar date as YYYY-MM-DD (not toISOString, which shifts to UTC)
export const toDateKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;

export const buildAttendanceSummary = (attendances) => {
  const summary = {
    present: 0,
    absent: 0,
    late: 0,
  };

  attendances.forEach((item) => {
    if (summary[item.status] !== undefined) {
      summary[item.status]++;
    }
  });

  return summary;
};

export const buildWeeklyAttendanceChartData = (attendances) => {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  const map = {
    Mon: { present: 0, absent: 0, late: 0 },
    Tue: { present: 0, absent: 0, late: 0 },
    Wed: { present: 0, absent: 0, late: 0 },
    Thu: { present: 0, absent: 0, late: 0 },
    Fri: { present: 0, absent: 0, late: 0 },
  };

  attendances.forEach((item) => {
    // Work dates are stored as UTC midnight of the Lagos day
    const dayIndex = new Date(item.date).getUTCDay();
    const dayMap = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const day = dayMap[dayIndex];

    if (map[day] && map[day][item.status] !== undefined) {
      map[day][item.status]++;
    }
  });

  return {
    labels: days,
    present: days.map((d) => map[d].present),
    absent: days.map((d) => map[d].absent),
    late: days.map((d) => map[d].late),
  };
};
