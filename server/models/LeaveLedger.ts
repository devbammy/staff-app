import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Leave balance ledger [3.3]. Append-only: a balance is the sum of a
 * person's entries for a type and year. Every change has a row, so a
 * balance can always be explained.
 *
 * `key` makes system entries idempotent (e.g. 'accrual:2030-03',
 * 'usage:<leaveId>:2030'); manual adjustments have no key.
 */
export const LEDGER_KINDS = [
  'accrual',
  'usage',
  'reversal',
  'adjustment',
  'carry_in',
  'carry_out',
  'expiry',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

const leaveLedgerSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    leaveType: { type: String, required: true },
    year: { type: Number, required: true },
    kind: { type: String, enum: LEDGER_KINDS, required: true },
    // Positive adds to the balance, negative takes away
    days: { type: Number, required: true },
    // Work date the entry applies from
    date: { type: Date, required: true },
    key: { type: String },
    leave: { type: mongoose.Schema.Types.ObjectId, ref: 'Leave' },
    note: { type: String, trim: true, maxlength: 300 },
    by: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

leaveLedgerSchema.index({ staff: 1, leaveType: 1, year: 1 });
// Year-wide leave reports [Phase 4: found with scripts/query-plans.ts]
leaveLedgerSchema.index({ year: 1, leaveType: 1 });
leaveLedgerSchema.index(
  { staff: 1, leaveType: 1, key: 1 },
  { unique: true, partialFilterExpression: { key: { $type: 'string' } } },
);
leaveLedgerSchema.plugin(tenantPlugin);

const LeaveLedger = mongoose.model('LeaveLedger', leaveLedgerSchema);
export default LeaveLedger;
