import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const salaryHistorySchema = new mongoose.Schema({
  staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', required: true },
  date: { type: Date, required: true },
  amount: { type: Number, required: true },
  reason: { type: String, required: true },
  description: { type: String },
  month: { type: Date, required: true },
});

salaryHistorySchema.index({ staff: 1, date: 1, reason: 1 });
salaryHistorySchema.index({ staff: 1, month: 1 });
// Penalty reports by date range [Phase 4: found with scripts/query-plans.ts]
salaryHistorySchema.index({ date: 1 });

salaryHistorySchema.plugin(tenantPlugin);

export default mongoose.model('SalaryHistory', salaryHistorySchema);
