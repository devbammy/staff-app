import mongoose from 'mongoose';

/**
 * One row per (job, key) run, e.g. ('auto-absent', '2030-01-07'). The unique
 * index is the lock: a second instance or a re-run can't start the same run.
 */
const jobRunSchema = new mongoose.Schema(
  {
    job: { type: String, required: true },
    key: { type: String, required: true },
    status: { type: String, enum: ['running', 'done', 'failed'], default: 'running' },
    startedAt: { type: Date, default: () => new Date() },
    finishedAt: Date,
    summary: mongoose.Schema.Types.Mixed,
    error: String,
  },
  { timestamps: false },
);

jobRunSchema.index({ job: 1, key: 1 }, { unique: true });

const JobRun = mongoose.model('JobRun', jobRunSchema);
export default JobRun;
