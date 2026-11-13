import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A scheduled email report [3.9]: the HR report or one department's,
 * weekly (on a weekday) or monthly (on a day of the month), as Excel or
 * PDF, sent at 07:00 Lagos to staff allowed to see it.
 */
const reportScheduleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    report: { type: String, enum: ['hr', 'department'], required: true },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    frequency: { type: String, enum: ['weekly', 'monthly'], required: true },
    // 1 = Monday … 5 = Friday
    weekday: { type: Number, min: 1, max: 7, default: 1 },
    // 1–28 so every month has it
    monthDay: { type: Number, min: 1, max: 28, default: 1 },
    // How many months the report covers
    months: { type: Number, min: 1, max: 24, default: 6 },
    format: { type: String, enum: ['xlsx', 'pdf'], default: 'xlsx' },
    recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Staff' }],
    active: { type: Boolean, default: true },
    lastSentAt: Date,
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

reportScheduleSchema.plugin(tenantPlugin);

const ReportSchedule = mongoose.model('ReportSchedule', reportScheduleSchema);
export default ReportSchedule;
