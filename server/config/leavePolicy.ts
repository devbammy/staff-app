// Leave types. Phase 3 adds per-type policies, balances and accruals.

export const LEAVE_TYPES = [
  'annual leave',
  'sick leave',
  'casual leave',
  'unpaid leave',
  'emergency leave',
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

// Backdating and request-length rules are HR-editable settings
// (services/settingsService.ts, defaults in DEFAULT_SETTINGS).
