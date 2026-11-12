import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A request to fix a day's attendance (forgot to clock in or out, device
 * trouble…) [3.2]. Approved by the person's manager or HR; approval updates
 * the Attendance row and adjusts penalties in one transaction.
 */
const reviewer = { id: mongoose.Schema.Types.ObjectId, name: String };

const attendanceCorrectionSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      index: true,
    },
    // Work date being corrected
    date: { type: Date, required: true },
    // Lagos wall-clock 'HH:MM' times the person says are right
    clockIn: { type: String },
    clockOut: { type: String },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    reviewedBy: reviewer,
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 500 },
    // What approval changed, for the record
    outcome: {
      statusBefore: String,
      statusAfter: String,
      penaltiesReversed: Number,
      penaltiesAdded: Number,
    },
  },
  { timestamps: true },
);

attendanceCorrectionSchema.plugin(tenantPlugin);

const AttendanceCorrection = mongoose.model(
  'AttendanceCorrection',
  attendanceCorrectionSchema,
);
export default AttendanceCorrection;
