import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Anonymous feedback to HR [3.7]. No person is stored. The sender gets a
 * private code (stored only as a hash) to read HR's replies and answer
 * back. Dates are kept to the day.
 */
export const FEEDBACK_TOPICS = ['idea', 'concern', 'praise', 'other'] as const;

const feedbackSchema = new mongoose.Schema(
  {
    topic: { type: String, enum: FEEDBACK_TOPICS, default: 'other' },
    message: { type: String, required: true, trim: true, maxlength: 4000 },
    codeHash: { type: String, required: true, select: false },
    day: { type: Date, required: true },
    status: { type: String, enum: ['new', 'read', 'answered', 'closed'], default: 'new' },
    replies: {
      type: [
        new mongoose.Schema(
          {
            from: { type: String, enum: ['hr', 'sender'], required: true },
            message: { type: String, required: true, trim: true, maxlength: 4000 },
            // HR replies name the person; the sender stays anonymous
            by: { type: String, trim: true },
            day: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: false },
);
feedbackSchema.index({ codeHash: 1 }, { unique: true });
feedbackSchema.index({ status: 1, day: -1 });
feedbackSchema.plugin(tenantPlugin);

const Feedback = mongoose.model('Feedback', feedbackSchema);
export default Feedback;
