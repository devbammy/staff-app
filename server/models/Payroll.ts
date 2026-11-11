import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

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
    baseSalary: {
      type: Number,
      required: true,
      help: "The staff's standard monthly pay before deductions",
    },
    totalDeductions: {
      type: Number,
      default: 0,
      help: 'Accumulated penalties from lateness/absence',
    },
    // Snapshot of the SalaryHistory lines summed into totalDeductions, so the
    // payslip stays stable even if history changes later [BUG-04]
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
      help: 'The final amount actually paid (Base - Deductions)',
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
  },
  { timestamps: true },
);

// Prevent duplicate payroll for same staff & month
payrollSchema.index({ staff: 1, month: 1 }, { unique: true });

payrollSchema.plugin(tenantPlugin);

const Payroll = mongoose.model('Payroll', payrollSchema);
export default Payroll;
