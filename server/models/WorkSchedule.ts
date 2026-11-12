import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';
import { DAY_MODES } from '../validation/settingsSchemas.js';

/**
 * A named working pattern [3.2]: clock-in times plus which weekdays are
 * office, remote or off. Assigned to a person (Staff.schedule) or a
 * department (Department.schedule); everyone else follows the default in
 * Settings. Day shifts only: every time is on the same Lagos day.
 */
const workScheduleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    clockInOpens: { type: String, required: true },
    lateAfter: { type: String, required: true },
    clockInCloses: { type: String, required: true },
    absentJobAt: { type: String, required: true },
    endsAt: { type: String, required: true },
    // Sunday … Saturday
    week: {
      type: [{ type: String, enum: DAY_MODES }],
      validate: (v: string[]) => v.length === 7,
      required: true,
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

workScheduleSchema.plugin(tenantPlugin);

const WorkSchedule = mongoose.model('WorkSchedule', workScheduleSchema);
export default WorkSchedule;
