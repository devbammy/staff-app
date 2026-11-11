import { tenantPlugin } from './plugins/tenant.js';
import mongoose, {
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';
import bcrypt from 'bcryptjs';

export const STAFF_MODEL_ROLES = ['admin', 'manager', 'staff', 'siwes'] as const;
export type StaffRole = (typeof STAFF_MODEL_ROLES)[number];

export const ADMIN_ROLES = ['super_admin', 'hr_admin', 'finance'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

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

    // ---- Access & account security (Phase 2 auth) ----
    // Admin-panel access on top of the job role; null = no admin access.
    // An HR officer is usually role 'staff' + adminRole 'hr_admin'.
    adminRole: {
      type: String,
      enum: [...ADMIN_ROLES, null],
      default: null,
    },
    // Set for new/seeded accounts and admin resets; the new UI forces a change
    mustChangePassword: { type: Boolean, default: false },
    // Tokens issued before this moment are rejected
    passwordChangedAt: { type: Date },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    // sha256 of the emailed reset token; the raw token is never stored
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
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
  // Revoke sessions issued before a password change (not on account creation).
  // 1s back-dating keeps a token issued right after this save valid.
  if (!this.isNew) this.passwordChangedAt = new Date(Date.now() - 1000);
});

// Match entered password with hashed password. Non-strings never match.
staffSchema.method('matchPassword', async function (enteredPassword: unknown) {
  if (typeof enteredPassword !== 'string') return false;
  return bcrypt.compare(enteredPassword, this.password);
});

/** Staff as safe to send to a client: never includes the password hash. */
export const toPublicStaff = (doc: StaffDocument) => {
  const {
    password: _password,
    passwordResetTokenHash: _resetHash,
    passwordResetExpires: _resetExpires,
    failedLoginAttempts: _failed,
    lockedUntil: _locked,
    ...rest
  } = doc.toObject();
  return rest;
};

staffSchema.plugin(tenantPlugin);

const Staff = mongoose.model<StaffFields, StaffModel>('Staff', staffSchema);
export default Staff;
