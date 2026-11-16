import { tenantPlugin } from './plugins/tenant.js';
import mongoose, {
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';
import bcrypt from 'bcryptjs';
import { nextStaffNumber } from '../lib/staffNumber.js';

export const STAFF_MODEL_ROLES = ['admin', 'manager', 'staff', 'siwes'] as const;
export type StaffRole = (typeof STAFF_MODEL_ROLES)[number];

export const ADMIN_ROLES = ['super_admin', 'hr_admin', 'finance'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const EMPLOYMENT_STAGES = ['probation', 'confirmed', 'suspended'] as const;
export type EmploymentStage = (typeof EMPLOYMENT_STAGES)[number];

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
    // Monthly gross. With a `pay` structure it's the structure's total
    // (kept in sync by services/payStructureService.ts) [3.4]
    salary: { type: Number, default: 0 },
    // Salary structure [3.4]; when missing, payroll splits `salary` using the
    // default split in the payroll rules
    pay: {
      type: new mongoose.Schema(
        {
          basic: { type: Number, default: 0, min: 0 },
          housing: { type: Number, default: 0, min: 0 },
          transport: { type: Number, default: 0, min: 0 },
          allowances: {
            type: [
              new mongoose.Schema(
                {
                  name: { type: String, required: true, trim: true, maxlength: 60 },
                  amount: { type: Number, required: true, min: 0 },
                  taxable: { type: Boolean, default: true },
                },
                { _id: false },
              ),
            ],
            default: [],
          },
          // Declared yearly rent, for PAYE rent relief
          annualRent: { type: Number, default: 0, min: 0 },
        },
        { _id: false },
      ),
      default: undefined,
    },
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
    // Personal details removed after the retention period (NDPA) [Phase 4].
    // The row stays so payroll and attendance history keep their owner.
    anonymisedAt: { type: Date, default: null },

    // ---- Employment details (Phase 3.1) ----
    // Dated changes go through EmploymentEvent (services/employmentService.ts);
    // these fields hold the current values.
    jobTitle: { type: String, trim: true },
    grade: { type: String, trim: true },
    employmentType: { type: String, enum: [...EMPLOYMENT_TYPES, null], default: null },
    startDate: { type: Date }, // work date (UTC midnight of the Lagos day)
    probationEndDate: { type: Date },
    // Lifecycle within an active account. Exits use status 'terminated'.
    // Legacy rows without the field are treated as confirmed.
    employmentStage: { type: String, enum: [...EMPLOYMENT_STAGES, null], default: null },
    // Reporting line. Falls back to the department team lead when unset.
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
    workLocation: { type: String, trim: true },
    // Permanent staff number, e.g. STO-0042 (lib/staffNumber.ts). Given on
    // creation, never reused; the seeded system admin row has none.
    staffNumber: { type: String, trim: true, uppercase: true },
    // Profile photo (lib/storage.ts, private). `version` changes with each
    // new photo, so image links can be cached forever.
    photo: {
      type: new mongoose.Schema(
        {
          publicId: { type: String, required: true },
          format: { type: String },
          version: { type: Number, required: true },
          updatedAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: undefined,
    },
    // Working pattern [3.2]; null = department's, else the company default
    schedule: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkSchedule',
      default: null,
    },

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
    // Two-factor sign-in (authenticator app) [Phase 4]
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactor: {
      // Encrypted with FIELD_ENCRYPTION_KEY (lib/crypto); never selected by default
      secret: { type: String, select: false },
      pendingSecret: { type: String, select: false },
      // sha256 of each unused recovery code
      recoveryHashes: { type: [String], select: false, default: undefined },
      // The last time step accepted, so a code can't be reused
      lastStep: { type: Number, select: false },
      enabledAt: { type: Date },
    },
  },
  { timestamps: true },
);

export type StaffFields = InferSchemaType<typeof staffSchema>;

export interface StaffMethods {
  matchPassword(enteredPassword: unknown): Promise<boolean>;
}

export type StaffModel = Model<StaffFields, object, StaffMethods>;
export type StaffDocument = HydratedDocument<StaffFields, StaffMethods>;

// Responses carry only the photo version; images come from /api/people/:id/photo
staffSchema.set('toJSON', {
  transform: (_doc, ret: Record<string, unknown>) => {
    const photo = ret.photo as { version?: number } | undefined;
    ret.photoVersion = photo?.version ?? null;
    delete ret.photo;
    return ret;
  },
});

staffSchema.index(
  { staffNumber: 1 },
  { unique: true, partialFilterExpression: { staffNumber: { $type: 'string' } } },
);

// Every new person gets the next staff number, in the same transaction
staffSchema.pre('save', async function () {
  if (!this.isNew || this.staffNumber || this.role === 'admin') return;
  this.staffNumber = await nextStaffNumber(this.$session() ?? null);
});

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
    twoFactor: _twoFactor,
    photo,
    ...rest
  } = doc.toObject();
  // Only the version: images are read through /api/people/:id/photo
  return { ...rest, photoVersion: photo?.version ?? null };
};

staffSchema.plugin(tenantPlugin);

const Staff = mongoose.model<StaffFields, StaffModel>('Staff', staffSchema);
export default Staff;
