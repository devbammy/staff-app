import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * An expense claim [3.8]: lines with receipts, then line manager →
 * finance approval. Finance's approval adds a non-taxable reimbursement
 * (PayItem) to an open payroll month; the claim is paid when that run is
 * locked.
 *
 * Status: draft → pending (stage manager | finance) → approved → paid,
 * or rejected / cancelled.
 */
export const EXPENSE_CATEGORIES = [
  'transport',
  'travel',
  'accommodation',
  'meals',
  'phone_internet',
  'supplies',
  'training',
  'client_entertainment',
  'other',
] as const;
export const CLAIM_STATUSES = [
  'draft',
  'pending',
  'approved',
  'rejected',
  'paid',
  'cancelled',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const fileSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true },
    resourceType: { type: String, required: true },
    format: String,
    bytes: Number,
    originalName: String,
  },
  { _id: false },
);

const expenseClaimSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    lines: {
      type: [
        new mongoose.Schema(
          {
            date: { type: Date, required: true },
            category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
            description: { type: String, required: true, trim: true, maxlength: 300 },
            // ₦, to the kobo
            amount: { type: Number, required: true, min: 0.01 },
            receipt: { type: fileSchema, default: null },
          },
          { _id: true },
        ),
      ],
      default: [],
    },
    total: { type: Number, default: 0 },
    status: { type: String, enum: CLAIM_STATUSES, default: 'draft' },
    stage: { type: String, enum: ['manager', 'finance', null], default: null },
    // Who approves at the manager stage (fixed when sent)
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    approvals: {
      type: [
        new mongoose.Schema(
          {
            level: { type: String, enum: ['manager', 'finance'], required: true },
            decision: { type: String, enum: ['approved', 'rejected'], required: true },
            by: who,
            note: { type: String, trim: true, maxlength: 1000 },
            at: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    submittedAt: Date,
    // Payroll month the reimbursement is paid in ('YYYY-MM')
    payMonth: { type: String, default: null },
    payItem: { type: mongoose.Schema.Types.ObjectId, ref: 'PayItem', default: null },
    paidAt: Date,
  },
  { timestamps: true },
);

expenseClaimSchema.index({ staff: 1, createdAt: -1 });
expenseClaimSchema.index({ status: 1, stage: 1 });
expenseClaimSchema.index({ payMonth: 1, status: 1 });
expenseClaimSchema.plugin(tenantPlugin);

const ExpenseClaim = mongoose.model('ExpenseClaim', expenseClaimSchema);
export default ExpenseClaim;
