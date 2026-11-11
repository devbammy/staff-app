// Leave rules. Phase 3 replaces this with per-type policies, balances and
// accruals; until then, change these values only here.

export const LEAVE_TYPES = [
  'annual leave',
  'sick leave',
  'casual leave',
  'unpaid leave',
  'emergency leave',
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_POLICY = Object.freeze({
  // Most leave must start today or later. These types may be filed after the
  // fact (e.g. a sick note handed in on return), up to this many days back.
  backdatableTypes: ['sick leave', 'emergency leave'] as LeaveType[],
  maxBackdateDays: 14,
  // Longest single request, in calendar days
  maxRequestDays: 120,
});
