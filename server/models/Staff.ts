import { tenantPlugin } from './plugins/tenant.js';
import mongoose, {
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';
import bcrypt from 'bcryptjs';

export const STAFF_MODEL_ROLES = ['admin', 'manager', 'staff', 'siwes'] as const;
export type StaffRole = (typeof STAFF_MODEL_ROLES)[number];

const staffSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    phone: { type: String },
    role: {
      type: String,
      enum: STAFF_MODEL_ROLES,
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
  { timestamps: true },
);

export type StaffFields = InferSchemaType<typeof staffSchema>;

export interface StaffMethods {
  matchPassword(enteredPassword: unknown): Promise<boolean>;
}

export type StaffModel = Model<StaffFields, object, StaffMethods>;
export type StaffDocument = HydratedDocument<StaffFields, StaffMethods>;

// Hash password before saving
staffSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Match entered password with hashed password. Non-strings never match.
staffSchema.method('matchPassword', async function (enteredPassword: unknown) {
  if (typeof enteredPassword !== 'string') return false;
  return bcrypt.compare(enteredPassword, this.password);
});

/** Staff as safe to send to a client: never includes the password hash. */
export const toPublicStaff = (doc: StaffDocument) => {
  const { password: _password, ...rest } = doc.toObject();
  return rest;
};

staffSchema.plugin(tenantPlugin);

const Staff = mongoose.model<StaffFields, StaffModel>('Staff', staffSchema);
export default Staff;
