import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * A public holiday or company day off [3.2]. Applies to everyone: no
 * clock-in, no absence, no penalty. `date` is a work date (UTC midnight of
 * the Lagos day).
 */
const holidaySchema = new mongoose.Schema(
  {
    date: { type: Date, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { timestamps: true },
);

holidaySchema.index({ organization: 1, date: 1 }, { unique: true });
holidaySchema.plugin(tenantPlugin);

const Holiday = mongoose.model('Holiday', holidaySchema);
export default Holiday;
