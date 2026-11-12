import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A month's payroll [3.4]: draft → review → approved → locked (paid).
 * Payslips (models/Payroll.ts) belong to a run. From approval on, nothing in
 * the run changes; mistakes are corrected with pay items in a later month.
 */
export const RUN_STATUSES = ['draft', 'review', 'approved', 'locked'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

const who = { id: mongoose.Schema.Types.ObjectId, name: String };

const payrollRunSchema = new mongoose.Schema(
  {
    month: { type: String, required: true }, // 'YYYY-MM'
    status: { type: String, enum: RUN_STATUSES, default: 'draft' },
    // The statutory rules used, as they were (models/PayrollConfig.ts)
    configVersion: { type: Number, required: true },
    config: { type: mongoose.Schema.Types.Mixed, required: true },
    totals: {
      headcount: { type: Number, default: 0 },
      gross: { type: Number, default: 0 },
      paye: { type: Number, default: 0 },
      pension: { type: Number, default: 0 },
      nhf: { type: Number, default: 0 },
      otherDeductions: { type: Number, default: 0 },
      net: { type: Number, default: 0 },
      employerPension: { type: Number, default: 0 },
      nsitf: { type: Number, default: 0 },
      employerCost: { type: Number, default: 0 },
    },
    warnings: { type: [String], default: [] },
    calculatedAt: { type: Date },
    createdBy: who,
    submittedBy: who,
    submittedAt: { type: Date },
    approvedBy: who,
    approvedAt: { type: Date },
    lockedBy: who,
    lockedAt: { type: Date },
    paymentMethod: { type: String },
    sentBackNote: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

payrollRunSchema.index({ organization: 1, month: 1 }, { unique: true });
payrollRunSchema.plugin(tenantPlugin);

const PayrollRun = mongoose.model('PayrollRun', payrollRunSchema);
export default PayrollRun;
