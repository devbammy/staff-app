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

    // 'weekend' = a rest day in the person's schedule (not only Sat/Sun)
    status: {
      type: String,
      enum: ['present', 'late', 'absent', 'pending', 'weekend', 'leave', 'holiday'],
      default: 'pending',
    },

    // How presence was shown [3.2]: inside a geofence or office network,
    // a reception kiosk QR code, or a remote day in their schedule
    mode: { type: String, enum: ['office', 'kiosk', 'remote', null], default: null },
    clientIp: { type: String },

    // Scheduled end of this day (overtime and missed clock-out) [3.2]
    scheduledEnd: { type: Date },
    // Closed by the system because they didn't clock out
    autoClockedOut: { type: Boolean, default: false },
    overtimeMinutes: { type: Number, default: 0 },
    overtimeStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', null],
      default: null,
    },
    overtimeReviewedBy: { id: mongoose.Schema.Types.ObjectId, name: String },
    // Changed through an approved correction request
    corrected: { type: Boolean, default: false },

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
// Day and month views, reports and jobs read by date across everyone [Phase 4: found with scripts/query-plans.ts]
attendanceSchema.index({ date: 1, status: 1 });
// Overtime approval queues
attendanceSchema.index({ overtimeStatus: 1, date: -1 });

attendanceSchema.plugin(tenantPlugin);

const Attendance = mongoose.model('Attendance', attendanceSchema);
export default Attendance;
