import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * An interview for an application [3.6]. Each interviewer fills in their
 * own scorecard; they don't see others' until they've sent theirs.
 */
export const RECOMMENDATIONS = ['strong_yes', 'yes', 'no', 'strong_no'] as const;

const interviewSchema = new mongoose.Schema(
  {
    application: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
    },
    requisition: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Requisition',
      required: true,
    },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'Candidate', required: true },
    title: { type: String, trim: true, maxlength: 120, default: 'Interview' },
    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, min: 10, max: 480, default: 45 },
    mode: { type: String, enum: ['in_person', 'video', 'phone'], default: 'in_person' },
    // Room, address or meeting link
    location: { type: String, trim: true, maxlength: 300 },
    interviewers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Staff' }],
    scorecards: {
      type: [
        new mongoose.Schema(
          {
            interviewer: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Staff',
              required: true,
            },
            ratings: [
              new mongoose.Schema(
                {
                  criterion: { type: String, required: true, trim: true, maxlength: 80 },
                  rating: { type: Number, min: 1, max: 5, required: true },
                },
                { _id: false },
              ),
            ],
            recommendation: { type: String, enum: RECOMMENDATIONS, required: true },
            notes: { type: String, trim: true, maxlength: 4000 },
            submittedAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    status: {
      type: String,
      enum: ['scheduled', 'completed', 'cancelled'],
      default: 'scheduled',
    },
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);

interviewSchema.index({ interviewers: 1, scheduledAt: 1 });
interviewSchema.index({ application: 1 });
interviewSchema.plugin(tenantPlugin);

const Interview = mongoose.model('Interview', interviewSchema);
export default Interview;
