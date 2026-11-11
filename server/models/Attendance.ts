import { tenantPlugin } from './plugins/tenant.js';
import mongoose from 'mongoose';

const attendanceSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },

    // Always store date as LOCAL midnight (Africa/Lagos logic)
    date: {
      type: Date,
      required: true,
    },

    status: {
      type: String,
      enum: ['present', 'late', 'absent', 'pending', 'weekend', 'leave'],
      default: 'pending',
    },

    // Whether a ₦ penalty has already been written to SalaryHistory for this day
    salaryDeducted: { type: Boolean, default: false },

    // Clock-in geolocation as reported by the device (client-supplied, see SEC-12)
    location: {
      lat: Number,
      lng: Number,
      accuracy: Number,
    },
    isLocationValid: Boolean,

    clockInTime: Date,
    clockOutTime: Date,
    workedHours: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

// One attendance per staff per day
attendanceSchema.index({ staff: 1, date: 1 }, { unique: true });

attendanceSchema.plugin(tenantPlugin);

const Attendance = mongoose.model('Attendance', attendanceSchema);
export default Attendance;
