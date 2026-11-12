import mongoose, { type InferSchemaType } from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * Personal and statutory details HR keeps about a person (1:1 with Staff).
 * Kept out of the Staff document so staff lists and sessions never load it.
 * Identifiers are encrypted at rest (lib/crypto.ts); only `last4` is plain.
 */
const encrypted = new mongoose.Schema(
  { enc: { type: String, required: true }, last4: { type: String } },
  { _id: false },
);

export const MARITAL_STATUSES = ['single', 'married', 'divorced', 'widowed'] as const;

const contact = {
  name: { type: String, trim: true },
  relationship: { type: String, trim: true },
  phone: { type: String, trim: true },
};

const employeeProfileSchema = new mongoose.Schema(
  {
    staff: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
      unique: true,
    },
    dateOfBirth: { type: Date },
    maritalStatus: { type: String, enum: [...MARITAL_STATUSES, null], default: null },
    nationality: { type: String, trim: true },
    stateOfOrigin: { type: String, trim: true },
    personalEmail: { type: String, trim: true, lowercase: true },
    address: {
      type: new mongoose.Schema(
        {
          line: { type: String, trim: true },
          city: { type: String, trim: true },
          state: { type: String, trim: true },
        },
        { _id: false },
      ),
      default: undefined,
    },
    emergencyContacts: {
      type: [new mongoose.Schema(contact, { _id: false })],
      default: [],
    },
    nextOfKin: {
      type: new mongoose.Schema(
        { ...contact, address: { type: String, trim: true } },
        { _id: false },
      ),
      default: undefined,
    },
    bank: {
      type: new mongoose.Schema(
        {
          bankName: { type: String, trim: true },
          accountName: { type: String, trim: true },
          accountNumber: { type: encrypted, default: undefined },
        },
        { _id: false },
      ),
      default: undefined,
    },
    pension: {
      type: new mongoose.Schema(
        {
          pfa: { type: String, trim: true },
          rsaPin: { type: encrypted, default: undefined },
        },
        { _id: false },
      ),
      default: undefined,
    },
    taxId: { type: encrypted, default: undefined },
    nhfNumber: { type: encrypted, default: undefined },
  },
  { timestamps: true },
);

employeeProfileSchema.plugin(tenantPlugin);

export type EmployeeProfileFields = InferSchemaType<typeof employeeProfileSchema>;

const EmployeeProfile = mongoose.model('EmployeeProfile', employeeProfileSchema);
export default EmployeeProfile;
