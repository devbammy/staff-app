import type { ClientSession } from 'mongoose';
import EmployeeProfile from '../models/EmployeeProfile.js';
import {
  decryptValue,
  encryptValue,
  type EncryptedValue,
  maskValue,
} from '../lib/crypto.js';
import type { ProfileInput } from '../validation/peopleSchemas.js';
import type { Id } from '../types/common.js';

/**
 * Personal and statutory details (EmployeeProfile).
 *
 * Input semantics (PUT and change requests): a missing key is left alone,
 * null clears it. Nested objects (address, bank, pension) merge, so changing
 * the bank name doesn't require retyping the account number. Emergency
 * contacts and next of kin are replaced as a whole.
 */
type Plain = Record<string, unknown>;

/** Paths holding identifiers that are encrypted at rest. */
const SENSITIVE_PATHS = [
  ['bank', 'accountNumber'],
  ['pension', 'rsaPin'],
  ['taxId'],
  ['nhfNumber'],
] as const;

const MERGED_OBJECTS = new Set(['address', 'bank', 'pension']);

const isEncrypted = (v: unknown): v is EncryptedValue =>
  Boolean(v && typeof v === 'object' && 'enc' in (v as object));

const mapSensitive = (input: Plain, fn: (value: unknown) => unknown): Plain => {
  const out: Plain = structuredClone(input);
  for (const path of SENSITIVE_PATHS) {
    if (path.length === 1) {
      if (out[path[0]] != null) out[path[0]] = fn(out[path[0]]);
    } else {
      const parent = out[path[0]] as Plain | null | undefined;
      if (parent && parent[path[1]] != null) parent[path[1]] = fn(parent[path[1]]);
    }
  }
  return out;
};

/** Profile input → what we store: sensitive strings become EncryptedValue. */
export const encryptInput = (input: ProfileInput): Plain =>
  mapSensitive(input as Plain, (v) => (typeof v === 'string' ? encryptValue(v) : v));

/** Stored changes (or a stored profile) with sensitive values masked. */
export const maskStored = (stored: Plain): Plain =>
  mapSensitive(stored, (v) => (isEncrypted(v) ? maskValue(v) : v));

type ProfileDoc = InstanceType<typeof EmployeeProfile>;

/** Apply stored (already encrypted) changes to a profile document. */
export const applyStoredChanges = (profile: ProfileDoc, changes: Plain): string[] => {
  const touched: string[] = [];
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || key === 'note') continue;
    touched.push(key);
    if (value === null) {
      profile.set(key, undefined);
    } else if (MERGED_OBJECTS.has(key)) {
      for (const [sub, subValue] of Object.entries(value as Plain)) {
        if (subValue === undefined) continue;
        profile.set(`${key}.${sub}`, subValue === null ? undefined : subValue);
      }
    } else {
      profile.set(key, value);
    }
  }
  return touched;
};

export const findOrNewProfile = async (
  staffId: Id,
  session: ClientSession | null = null,
): Promise<ProfileDoc> =>
  (await EmployeeProfile.findOne({ staff: staffId }).session(session)) ??
  new EmployeeProfile({ staff: staffId });

/** A stored profile as safe to audit: identifiers masked, internals dropped. */
export const auditView = (profile: ProfileDoc | null): Plain | null => {
  if (!profile) return null;
  const view = profile.toObject() as Plain;
  for (const key of ['_id', '__v', 'staff', 'organization', 'createdAt', 'updatedAt']) {
    delete view[key];
  }
  return maskStored(view);
};

const reveal = (v: unknown, show: boolean): string | null =>
  isEncrypted(v) ? (show ? decryptValue(v) : maskValue(v)) : null;

/** A profile as sent to the client. Identifiers are masked unless `revealed`. */
export const presentProfile = (profile: ProfileDoc | null, revealed: boolean) => {
  const p = (profile?.toObject() ?? {}) as Plain & {
    bank?: Plain;
    pension?: Plain;
  };
  const bank = p.bank as Plain | undefined;
  const pension = p.pension as Plain | undefined;
  return {
    dateOfBirth: p.dateOfBirth ?? null,
    maritalStatus: p.maritalStatus ?? null,
    nationality: p.nationality ?? null,
    stateOfOrigin: p.stateOfOrigin ?? null,
    personalEmail: p.personalEmail ?? null,
    address: p.address ?? null,
    emergencyContacts: p.emergencyContacts ?? [],
    nextOfKin: p.nextOfKin ?? null,
    bank: bank
      ? {
          bankName: bank.bankName ?? null,
          accountName: bank.accountName ?? null,
          accountNumber: reveal(bank.accountNumber, revealed),
        }
      : null,
    pension: pension
      ? { pfa: pension.pfa ?? null, rsaPin: reveal(pension.rsaPin, revealed) }
      : null,
    taxId: reveal(p.taxId, revealed),
    nhfNumber: reveal(p.nhfNumber, revealed),
    hasSensitive: SENSITIVE_PATHS.some((path) =>
      path.length === 1
        ? isEncrypted(p[path[0]])
        : isEncrypted((p[path[0]] as Plain | undefined)?.[path[1]]),
    ),
    revealed,
    updatedAt: p.updatedAt ?? null,
  };
};
