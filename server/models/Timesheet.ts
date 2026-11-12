import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A weekly timesheet for contract and part-time staff [3.2]. One per person
 * per week (weekStart = Monday work date). Draft → submitted → approved or
 * rejected (a rejected sheet can be edited and submitted again).
 */
const timesheetSchema = new mongoose.Schema(
  {
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    weekStart: { type: Date, required: true },
    entries: {
      type: [
        new mongoose.Schema(
          {
            date: { type: Date, required: true },
            hours: { type: Number, required: true, min: 0, max: 24 },
            note: { type: String, trim: true, maxlength: 300 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    totalHours: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['draft', 'submitted', 'approved', 'rejected'],
      default: 'draft',
      index: true,
    },
    submittedAt: { type: Date },
    reviewedBy: { id: mongoose.Schema.Types.ObjectId, name: String },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

timesheetSchema.index({ staff: 1, weekStart: 1 }, { unique: true });
timesheetSchema.plugin(tenantPlugin);

const Timesheet = mongoose.model('Timesheet', timesheetSchema);
export default Timesheet;
