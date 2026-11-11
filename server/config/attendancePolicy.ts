// Attendance windows, penalties and office geofences are HR-editable
// settings now (services/settingsService.ts, defaults in DEFAULT_SETTINGS).

// SalaryHistory.reason values. Keep them stable: duplicate protection and
// leave reconciliation look them up by exact string.
export const DEDUCTION_REASONS = Object.freeze({
  late: 'Late arrival',
  absent: 'Absent (no clock-in)',
});
