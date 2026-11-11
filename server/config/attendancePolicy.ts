// Single source of truth for attendance windows and penalties. [BUG-09]
// All times are Lagos wall-clock (HH:MM). Phase 2 moves these into an
// HR-editable Settings collection; until then, change them only here.

export const ATTENDANCE_POLICY = Object.freeze({
  // Clock-in button becomes available
  clockInOpens: { hours: 8, minutes: 30 },
  // Clocking in at or after this time is "late"
  lateAfter: { hours: 9, minutes: 15 },
  // Clock-in is refused at or after this time (UI and server agree)
  clockInCloses: { hours: 9, minutes: 30 },
  // Auto-absent job runs at this time on weekdays (must be >= clockInCloses)
  absentJobAt: { hours: 10, minutes: 0 },

  // Penalties in naira, written to SalaryHistory
  penalties: Object.freeze({
    late: 500,
    absent: 500,
  }),
});

// SalaryHistory.reason values. Keep them stable: duplicate protection and
// leave reconciliation look them up by exact string.
export const DEDUCTION_REASONS = Object.freeze({
  late: 'Late arrival',
  absent: 'Absent (no clock-in)',
});
