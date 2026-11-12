import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * What a review cycle asks [3.5]: the competencies rated 1–5, whether the
 * person reviews themselves first, whether goals are part of it, and
 * whether colleagues are asked for feedback (360).
 */
const reviewTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    competencies: {
      type: [
        new mongoose.Schema(
          {
            key: { type: String, required: true },
            name: { type: String, required: true, trim: true, maxlength: 60 },
            description: { type: String, trim: true, maxlength: 300 },
          },
          { _id: false },
        ),
      ],
      validate: (v: unknown[]) => v.length > 0 && v.length <= 12,
    },
    selfReview: { type: Boolean, default: true },
    includeGoals: { type: Boolean, default: true },
    peerFeedback: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

reviewTemplateSchema.plugin(tenantPlugin);

const ReviewTemplate = mongoose.model('ReviewTemplate', reviewTemplateSchema);
export default ReviewTemplate;
