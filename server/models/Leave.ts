import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

/**
 * A leave request. Flow [3.3]: pending (stage 'manager' → 'hr') → approved
 * or rejected; a pending or not-yet-started request can be cancelled, and an
 * approved leave in progress can be recalled (ended early).
 */
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;

const stepSchema = new mongoose.Schema(
  {
    level: { type: String, enum: ['manager', 'hr'], required: true },
    decision: { type: String, enum: ['approved', 'rejected'], required: true },
    by: { id: mongoose.Schema.Types.ObjectId, name: String },
    at: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false },
);

const leaveSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    // A LeavePolicy code ('annual leave', 'maternity leave', …)
    leaveType: { type: String, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    // Days that count against the balance (working days, or calendar days
    // for types that count them), worked out when requested
    days: { type: Number },
    reason: { type: String },
    status: {
      type: String,
      enum: LEAVE_STATUSES,
      default: 'pending',
    },
    // Who decides next while pending; legacy rows without it go to HR
    stage: { type: String, enum: ['manager', 'hr', null], default: null },
    approvals: { type: [stepSchema], default: [] },
    // Sick note or other supporting document (private storage)
    attachment: {
      type: new mongoose.Schema(
        {
          publicId: String,
          resourceType: String,
          format: String,
          bytes: Number,
          originalName: String,
          mimeType: String,
        },
        { _id: false },
      ),
      default: undefined,
    },
    cancelledAt: { type: Date },
    // Ended early: the original end is kept
    recalledAt: { type: Date },
    recalledBy: { id: mongoose.Schema.Types.ObjectId, name: String },
    originalEndDate: { type: Date },
    // Legacy: the single env-based admin has no Staff id, so this was always
    // null. Kept for old rows; new reviews use the fields below. [BUG-12]
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
    },
    reviewedByEmail: { type: String },
    reviewedAt: { type: Date },
    // What approval changed in attendance/deductions (audit trail)
    reconciliation: {
      _id: false,
      daysConvertedToLeave: { type: Number, default: 0 },
      deductionsReversed: { type: Number, default: 0 },
      amountReversed: { type: Number, default: 0 },
      lockedMonths: [String],
    },
  },
  { timestamps: true },
);

leaveSchema.index({ staff: 1, startDate: 1 });
// Approval queues and "who's off" overlap queries [Phase 4: found with scripts/query-plans.ts]
leaveSchema.index({ status: 1, startDate: 1, endDate: 1 });
leaveSchema.plugin(tenantPlugin);

const Leave = mongoose.model('Leave', leaveSchema);
export default Leave;
