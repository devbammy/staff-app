import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Statutory payroll rules, versioned [3.4]. Each edit saves a new version
 * that applies from `effectiveFrom` (YYYY-MM); older versions stay so past
 * runs can be explained (runs also keep a snapshot). A version must be
 * confirmed (by finance, after an accountant has checked it) before any run
 * using it can be approved.
 */
const bandSchema = new mongoose.Schema(
  {
    // Upper limit of annual chargeable income for this band; null = no limit
    upTo: { type: Number, default: null },
    rate: { type: Number, required: true, min: 0, max: 1 },
  },
  { _id: false },
);

const payrollConfigSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    effectiveFrom: { type: String, required: true }, // 'YYYY-MM'
    taxLawLabel: { type: String, trim: true, maxlength: 120 },
    payeBands: { type: [bandSchema], required: true },
    reliefs: {
      pensionDeductible: { type: Boolean, default: true },
      nhfDeductible: { type: Boolean, default: true },
      // Rent relief: rate × declared annual rent, capped
      rentReliefRate: { type: Number, default: 0.2 },
      rentReliefCap: { type: Number, default: 500_000 },
    },
    pension: {
      enabled: { type: Boolean, default: true },
      employeeRate: { type: Number, default: 0.08 },
      employerRate: { type: Number, default: 0.1 },
    },
    nhf: {
      enabled: { type: Boolean, default: true },
      rate: { type: Number, default: 0.025 },
    },
    nsitf: {
      enabled: { type: Boolean, default: true },
      employerRate: { type: Number, default: 0.01 },
    },
    overtime: {
      enabled: { type: Boolean, default: false },
      // × the hourly rate (monthly gross / (working days × hours a day))
      multiplier: { type: Number, default: 1.5 },
      hoursPerDay: { type: Number, default: 8 },
    },
    // How a plain monthly salary splits when someone has no structure
    defaultSplit: {
      basic: { type: Number, default: 0.5 },
      housing: { type: Number, default: 0.3 },
      transport: { type: Number, default: 0.2 },
    },
    confirmedBy: { id: mongoose.Schema.Types.ObjectId, name: String },
    confirmedAt: { type: Date },
    confirmationNote: { type: String, trim: true, maxlength: 500 },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

payrollConfigSchema.index({ organization: 1, version: 1 }, { unique: true });
payrollConfigSchema.plugin(tenantPlugin);

const PayrollConfig = mongoose.model('PayrollConfig', payrollConfigSchema);
export default PayrollConfig;
