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
      enum: ['present', 'late', 'absent', 'pending', 'weekend'],
      default: 'pending',
    },

    clockInTime: Date,
    clockOutTime: Date,
    workedHours: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// One attendance per staff per day
attendanceSchema.index({ staff: 1, date: 1 }, { unique: true });

const Attendance = mongoose.model('Attendance', attendanceSchema);
export default Attendance;
