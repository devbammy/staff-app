import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A one-off amount for one person in one month's payroll [3.4]: a bonus,
 * reimbursement, extra allowance, or other deduction. Also how a locked
 * payslip is corrected: with an item in a later month.
 */
export const PAY_ITEM_KINDS = [
  'bonus',
  'reimbursement',
  'allowance',
  'deduction',
] as const;
export type PayItemKind = (typeof PAY_ITEM_KINDS)[number];

const payItemSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    month: { type: String, required: true }, // 'YYYY-MM'
    kind: { type: String, enum: PAY_ITEM_KINDS, required: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    amount: { type: Number, required: true, min: 0.01 },
    // Reimbursements aren't taxable; the others default to taxable
    taxable: { type: Boolean, default: true },
    // Where it came from, when not added by hand (e.g. an expense claim) [3.8]
    // ('kind', not 'type': Mongoose reads a nested 'type' key as the type)
    source: {
      kind: { type: String, enum: ['ExpenseClaim'] },
      id: mongoose.Schema.Types.ObjectId,
    },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

payItemSchema.index({ month: 1, staff: 1 });
payItemSchema.plugin(tenantPlugin);

const PayItem = mongoose.model('PayItem', payItemSchema);
export default PayItem;
