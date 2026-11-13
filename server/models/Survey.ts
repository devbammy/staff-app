import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Pulse surveys [3.7].
 *
 * Anonymity: who answered (SurveyParticipation, to stop answering twice)
 * and what they answered (SurveyResponse) are separate collections with no
 * link between them. Participation keeps only the day; responses keep no
 * time and no person when the survey is anonymous. Results are shown only
 * once enough people have answered (Settings → minSurveyResponses), and
 * the same for each department.
 */
export const QUESTION_KINDS = ['scale', 'enps', 'choice', 'text'] as const;

const surveySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    intro: { type: String, trim: true, maxlength: 1000 },
    questions: {
      type: [
        new mongoose.Schema(
          {
            key: { type: String, required: true },
            kind: { type: String, enum: QUESTION_KINDS, required: true },
            text: { type: String, required: true, trim: true, maxlength: 300 },
            options: [{ type: String, trim: true, maxlength: 80 }],
            required: { type: Boolean, default: true },
          },
          { _id: false },
        ),
      ],
      validate: (v: unknown[]) => v.length > 0 && v.length <= 20,
    },
    anonymous: { type: Boolean, default: true },
    audience: { type: String, enum: ['all', 'departments'], default: 'all' },
    departments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Department' }],
    recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Staff' }],
    status: { type: String, enum: ['draft', 'open', 'closed'], default: 'draft' },
    opensAt: Date,
    closesAt: Date,
    createdBy: { id: mongoose.Schema.Types.ObjectId, name: String },
  },
  { timestamps: true },
);
surveySchema.plugin(tenantPlugin);
const Survey = mongoose.model('Survey', surveySchema);
export default Survey;

const participationSchema = new mongoose.Schema(
  {
    survey: { type: mongoose.Schema.Types.ObjectId, ref: 'Survey', required: true },
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
    // Day only, so it can't be matched to a response by time
    day: { type: Date, required: true },
  },
  { timestamps: false },
);
participationSchema.index({ survey: 1, staff: 1 }, { unique: true });
participationSchema.plugin(tenantPlugin);
export const SurveyParticipation = mongoose.model(
  'SurveyParticipation',
  participationSchema,
);

const responseSchema = new mongoose.Schema(
  {
    survey: { type: mongoose.Schema.Types.ObjectId, ref: 'Survey', required: true },
    answers: [
      new mongoose.Schema(
        {
          key: { type: String, required: true },
          value: { type: mongoose.Schema.Types.Mixed, required: true },
        },
        { _id: false },
      ),
    ],
    // For department breakdowns (shown only for big enough groups)
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    // Only when the survey isn't anonymous
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
  },
  // No timestamps: they could link a response to a participation
  { timestamps: false },
);
responseSchema.index({ survey: 1 });
responseSchema.plugin(tenantPlugin);
export const SurveyResponse = mongoose.model('SurveyResponse', responseSchema);
