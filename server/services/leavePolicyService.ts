import LeavePolicy, { type Accrual } from '../models/LeavePolicy.js';
import { AppError } from '../lib/errors.js';

/**
 * Leave types and their rules [3.3]. The defaults follow Nigerian Labour Act
 * guidance and common practice; HR changes them under Leave → Policies.
 * - Annual: the Act's minimum is 6 working days after 12 months' service;
 *   20 is a common company figure, accrued monthly, after probation.
 * - Sick: up to 12 working days a year on full pay, with a medical
 *   certificate (asked for above 2 days here).
 * - Maternity: 12 weeks (84 calendar days).
 * - Paternity: 14 working days (federal public service practice).
 */
export interface PolicyFields {
  code: string;
  name: string;
  accrual: Accrual;
  entitlementDays: number;
  carryOverMax: number;
  carryOverExpiryMonth: number | null;
  afterProbationOnly: boolean;
  gender: 'any' | 'female' | 'male';
  paid: boolean;
  countCalendarDays: boolean;
  attachmentRequiredOverDays: number | null;
  backdatable: boolean;
  sortOrder: number;
}

const base = {
  carryOverMax: 0,
  carryOverExpiryMonth: null,
  afterProbationOnly: false,
  gender: 'any' as const,
  paid: true,
  countCalendarDays: false,
  attachmentRequiredOverDays: null,
  backdatable: false,
};

export const DEFAULT_POLICIES: PolicyFields[] = [
  {
    ...base,
    code: 'annual leave',
    name: 'Annual leave',
    accrual: 'monthly',
    entitlementDays: 20,
    carryOverMax: 5,
    carryOverExpiryMonth: 4,
    afterProbationOnly: true,
    sortOrder: 10,
  },
  {
    ...base,
    code: 'sick leave',
    name: 'Sick leave',
    accrual: 'yearly',
    entitlementDays: 12,
    attachmentRequiredOverDays: 2,
    backdatable: true,
    sortOrder: 20,
  },
  {
    ...base,
    code: 'casual leave',
    name: 'Casual leave',
    accrual: 'yearly',
    entitlementDays: 5,
    sortOrder: 30,
  },
  {
    ...base,
    code: 'emergency leave',
    name: 'Emergency leave',
    accrual: 'yearly',
    entitlementDays: 3,
    backdatable: true,
    sortOrder: 40,
  },
  {
    ...base,
    code: 'maternity leave',
    name: 'Maternity leave',
    accrual: 'yearly',
    entitlementDays: 84,
    gender: 'female',
    countCalendarDays: true,
    attachmentRequiredOverDays: 0,
    sortOrder: 50,
  },
  {
    ...base,
    code: 'paternity leave',
    name: 'Paternity leave',
    accrual: 'yearly',
    entitlementDays: 14,
    gender: 'male',
    sortOrder: 60,
  },
  {
    ...base,
    code: 'unpaid leave',
    name: 'Unpaid leave',
    accrual: 'none',
    entitlementDays: 0,
    paid: false,
    sortOrder: 70,
  },
];

/**
 * Insert any default types that are missing (idempotent). Checked on every
 * use rather than cached, so it survives the collection being emptied.
 */
export const ensureDefaultPolicies = async () => {
  if ((await LeavePolicy.estimatedDocumentCount()) >= DEFAULT_POLICIES.length) return;
  const existing = new Set(
    (await LeavePolicy.find().select('code').lean()).map((p) => p.code),
  );
  const missing = DEFAULT_POLICIES.filter((p) => !existing.has(p.code));
  if (missing.length) {
    try {
      await LeavePolicy.insertMany(missing, { ordered: false });
    } catch (error) {
      // Another request seeded at the same time
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
};

export const listPolicies = async ({ includeInactive = false } = {}) => {
  await ensureDefaultPolicies();
  return LeavePolicy.find(includeInactive ? {} : { active: true })
    .sort({ sortOrder: 1, name: 1 })
    .lean();
};

export const getPolicy = async (code: string) => {
  await ensureDefaultPolicies();
  const policy = await LeavePolicy.findOne({
    code: code.trim().toLowerCase(),
    active: true,
  }).lean();
  if (!policy) throw new AppError('That type of leave isn’t available');
  return policy;
};

export type PolicyDoc = Awaited<ReturnType<typeof getPolicy>>;

interface PersonForEligibility {
  gender?: string | null;
  employmentStage?: string | null;
  status?: string | null;
}

/** Can this person use this type? Returns the reason when not. */
export const eligibility = (
  policy: Pick<PolicyFields, 'gender' | 'afterProbationOnly' | 'name'>,
  person: PersonForEligibility,
): { ok: boolean; reason?: string } => {
  if (policy.gender !== 'any' && person.gender !== policy.gender) {
    return {
      ok: false,
      reason: person.gender
        ? `${policy.name} isn’t available to you`
        : `${policy.name} needs your gender on your HR record. Ask HR to add it.`,
    };
  }
  if (policy.afterProbationOnly && person.employmentStage === 'probation') {
    return {
      ok: false,
      reason: `${policy.name} is available once you’re confirmed after probation`,
    };
  }
  return { ok: true };
};

/** 'Annual leave' → 'annual leave' (codes are lower-case names). */
export const codeFor = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
