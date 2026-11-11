// models/Leave.js
import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const leaveSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    leaveType: {
      type: String,
      enum: [
        'annual leave',
        'sick leave',
        'casual leave',
        'unpaid leave',
        'emergency leave',
      ],
      required: true,
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    reason: { type: String },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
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

leaveSchema.plugin(tenantPlugin);

const Leave = mongoose.model('Leave', leaveSchema);
export default Leave;
