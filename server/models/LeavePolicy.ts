import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A leave type and its rules [3.3]. `code` is what Leave.leaveType stores
 * (the original five types keep their names, e.g. 'annual leave').
 * HR edits these; defaults follow Nigerian Labour Act guidance
 * (services/leavePolicyService.ts).
 */
export const ACCRUALS = ['yearly', 'monthly', 'none'] as const;
export type Accrual = (typeof ACCRUALS)[number];

const leavePolicySchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    active: { type: Boolean, default: true },
    // yearly: the whole entitlement on 1 January (prorated in the joining
    // year); monthly: a twelfth at the start of each month; none: not
    // tracked (no balance, no limit)
    accrual: { type: String, enum: ACCRUALS, required: true },
    entitlementDays: { type: Number, default: 0, min: 0, max: 366 },
    // Unused days carried into the next year, and when they lapse
    carryOverMax: { type: Number, default: 0, min: 0, max: 366 },
    // Carried days expire at the start of this month of the new year
    // (e.g. 4 = 1 April); null = they don't expire
    carryOverExpiryMonth: { type: Number, default: null, min: 2, max: 12 },
    afterProbationOnly: { type: Boolean, default: false },
    gender: { type: String, enum: ['any', 'female', 'male'], default: 'any' },
    paid: { type: Boolean, default: true },
    // Maternity leave counts calendar days; everything else working days
    countCalendarDays: { type: Boolean, default: false },
    // A supporting document is needed when a request is longer than this
    attachmentRequiredOverDays: { type: Number, default: null, min: 0 },
    // Can be requested after the days have passed (e.g. sickness)
    backdatable: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
  },
  { timestamps: true },
);

leavePolicySchema.index({ organization: 1, code: 1 }, { unique: true });
leavePolicySchema.plugin(tenantPlugin);

const LeavePolicy = mongoose.model('LeavePolicy', leavePolicySchema);
export default LeavePolicy;
