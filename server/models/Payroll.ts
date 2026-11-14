import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

/**
 * A payslip: one person, one month. Since 3.4 payslips belong to a
 * PayrollRun and carry itemised earnings, deductions and employer
 * contributions. Older payslips (no `run`) only have the base/deduction
 * fields and count as final.
 */
const lineSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    label: { type: String, required: true },
    amount: { type: Number, required: true },
    taxable: { type: Boolean },
    // For loan instalments: which loan
    ref: { type: mongoose.Schema.Types.ObjectId },
  },
  { _id: false },
);

const payrollSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    month: {
      type: String, // 'YYYY-MM' (validated on generate)
      required: true,
    },
    run: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', default: undefined },
    // Final once the run is approved (or for payslips from before runs)
    locked: { type: Boolean, default: false },
    // Gross pay for the month (before deductions)
    baseSalary: {
      type: Number,
      required: true,
    },
    earnings: { type: [lineSchema], default: undefined },
    deductions: { type: [lineSchema], default: undefined },
    employer: { type: [lineSchema], default: undefined },
    taxableMonthly: { type: Number },
    paye: { type: Number },
    pension: { type: Number },
    nhf: { type: Number },
    // Everything taken off (statutory + penalties + loans + other)
    totalDeductions: {
      type: Number,
      default: 0,
    },
    // Penalties only (legacy payslips): the SalaryHistory lines summed
    deductionBreakdown: [
      {
        _id: false,
        date: Date,
        reason: String,
        amount: Number,
      },
    ],
    netSalary: {
      type: Number,
      required: true,
    },
    warnings: { type: [String], default: undefined },
    // Snapshot for the payslip and bank schedule
    snapshot: {
      name: String,
      jobTitle: String,
      department: String,
      bankName: String,
      accountLast4: String,
    },
    status: {
      type: String,
      enum: ['pending', 'paid'],
      default: 'pending',
    },
    paidAt: {
      type: Date,
    },
    paymentMethod: {
      type: String,
      enum: ['Bank Transfer', 'Cash', 'Check', 'N/A'],
      default: 'N/A',
    },
    emailedAt: { type: Date },
  },
  { timestamps: true },
);

// Prevent duplicate payroll for same staff & month
payrollSchema.index({ staff: 1, month: 1 }, { unique: true });
payrollSchema.index({ run: 1 });
// Month-wide payroll reports and checks [Phase 4: found with scripts/query-plans.ts]
payrollSchema.index({ month: 1, status: 1 });

payrollSchema.plugin(tenantPlugin);

const Payroll = mongoose.model('Payroll', payrollSchema);
export default Payroll;
