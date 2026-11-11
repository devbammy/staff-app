import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const staffSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    phone: { type: String },
    role: {
      type: String,
      enum: ['admin', 'manager', 'staff', 'siwes'],
      default: 'staff',
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
    },
    gender: { type: String },
    salary: { type: Number, default: 0 },
    // DEPRECATED [BUG-05]: legacy running counter, no longer updated.
    // Deductions live in SalaryHistory; use GET /payroll/me/deductions.
    deductions: {
      type: Number,
      default: 0,
    },
    documents: [{ type: String }],

    // Employment status. Staff are never hard-deleted [BUG-16].
    // Legacy rows without the field are treated as active.
    status: {
      type: String,
      enum: ['active', 'terminated'],
      default: 'active',
    },
    terminatedAt: { type: Date },
  },
  { timestamps: true }
);

// Hash password before saving
staffSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Match entered password with hashed password
staffSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

const Staff = mongoose.model('Staff', staffSchema);
export default Staff;
