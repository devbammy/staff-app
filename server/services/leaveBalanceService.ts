import type { ClientSession } from 'mongoose';
import Leave from '../models/Leave.js';
import LeaveLedger, { type LedgerKind } from '../models/LeaveLedger.js';
import Staff from '../models/Staff.js';
import { workDateOf } from '../lib/time.js';
import { eligibility, listPolicies, type PolicyDoc } from './leavePolicyService.js';
import { getSettings } from './settingsService.js';
import type { Id } from '../types/common.js';

/**
 * Leave balances [3.3], kept as a ledger (models/LeaveLedger.ts).
 *
 * Accrual is worked out on demand (and by the daily job) and written as
 * idempotent entries, so reading a balance twice never doubles it:
 * - yearly: the whole entitlement on 1 January, prorated by month in the
 *   year someone joins
 * - monthly: a twelfth of it on the 1st of each month
 * At the start of a year, up to `carryOverMax` unused days move into the new
 * year (the rest lapse), and carried days not used by `carryOverExpiryMonth`
 * lapse too. Usage draws on carried days first.
 */
const round = (n: number) => Math.round(n * 100) / 100;

/** Month m's (0–11) share of a yearly entitlement, from rounded running totals. */
const monthlyShare = (entitlement: number, m: number) =>
  round(round((entitlement * (m + 1)) / 12) - round((entitlement * m) / 12));
const utc = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m, d));

interface Person {
  _id: unknown;
  startDate?: Date | null;
  createdAt?: Date;
  gender?: string | null;
  employmentStage?: string | null;
}

/**
 * When this person's balances begin: their start date, but never before
 * 1 January of the "balances start" year in Settings (when the company began
 * tracking leave here). Earlier history isn't known, so it isn't invented;
 * HR enters any opening carry-over as an adjustment.
 */
const startOf = async (p: Person) => {
  const joined = workDateOf(p.startDate ?? p.createdAt ?? new Date());
  const from = utc((await getSettings()).leave.balancesStartYear, 0);
  return joined > from ? joined : from;
};

const add = async (
  staff: unknown,
  policy: PolicyDoc,
  entry: {
    year: number;
    kind: LedgerKind;
    days: number;
    date: Date;
    key?: string;
    note?: string;
    leave?: unknown;
    by?: { id: string; name: string };
  },
  session: ClientSession | null = null,
  known?: Set<string>,
) => {
  if (entry.days === 0 && entry.kind !== 'adjustment') return;
  // Already written: skip without asking the database
  if (entry.key && known?.has(entry.key)) return;
  try {
    await LeaveLedger.create(
      [{ staff, leaveType: policy.code, ...entry, days: round(entry.days) }],
      { session },
    );
    if (entry.key) known?.add(entry.key);
  } catch (error) {
    // Already recorded (idempotent key)
    if ((error as { code?: number }).code !== 11000) throw error;
  }
};

const sumFor = async (
  staff: unknown,
  code: string,
  year: number,
  filter: Record<string, unknown> = {},
) => {
  const [row] = await LeaveLedger.aggregate<{ total: number }>([
    { $match: { staff, leaveType: code, year, ...filter } },
    { $group: { _id: null, total: { $sum: '$days' } } },
  ]);
  return round(row?.total ?? 0);
};

/** Write any accrual, carry-over and expiry entries due up to `asOf`. */
export const ensureYear = async (
  person: Person,
  policy: PolicyDoc,
  year: number,
  asOf: Date = workDateOf(new Date()),
  existing?: Set<string>,
): Promise<void> => {
  if (policy.accrual === 'none') return;
  if (policy.gender !== 'any' && person.gender !== policy.gender) return;
  const start = await startOf(person);
  const startYear = start.getUTCFullYear();
  if (year < startYear || utc(year, 0) > asOf) return;
  // System entries already written for this person and type (one query)
  const known =
    existing ??
    new Set(
      (
        await LeaveLedger.find({
          staff: person._id,
          leaveType: policy.code,
          key: { $type: 'string' },
        })
          .select('key')
          .lean()
      ).map((e) => e.key as string),
    );

  // Last year first, so its leftover can carry over
  if (year > startYear) {
    await ensureYear(person, policy, year - 1, asOf, known);
    // Once the year-end entries exist, last year nets to zero, so read the
    // carried amount back instead of working it out again
    const alreadyCarried = await sumFor(person._id, policy.code, year, {
      kind: 'carry_in',
    });
    const left = alreadyCarried > 0 ? 0 : await sumFor(person._id, policy.code, year - 1);
    const carried =
      alreadyCarried > 0
        ? alreadyCarried
        : Math.max(0, Math.min(left, policy.carryOverMax));
    const lapsed = alreadyCarried > 0 ? 0 : round(Math.max(0, left) - carried);
    const yearEnd = utc(year - 1, 11, 31);
    if (lapsed > 0) {
      await add(
        person._id,
        policy,
        {
          year: year - 1,
          kind: 'expiry',
          days: -lapsed,
          date: yearEnd,
          key: `yearend:${year - 1}`,
          note: 'Unused at the end of the year',
        },
        null,
        known,
      );
    }
    if (carried > 0) {
      await add(
        person._id,
        policy,
        {
          year: year - 1,
          kind: 'carry_out',
          days: -carried,
          date: yearEnd,
          key: `carryout:${year - 1}`,
          note: `Carried into ${year}`,
        },
        null,
        known,
      );
      await add(
        person._id,
        policy,
        {
          year,
          kind: 'carry_in',
          days: carried,
          date: utc(year, 0),
          key: `carry:${year}`,
          note: `Carried over from ${year - 1}`,
        },
        null,
        known,
      );
    }
    // Carried days lapse if unused by the expiry month
    if (carried > 0 && policy.carryOverExpiryMonth) {
      const expiry = utc(year, policy.carryOverExpiryMonth - 1);
      if (asOf >= expiry) {
        const usedBefore = -(await sumFor(person._id, policy.code, year, {
          kind: { $in: ['usage', 'reversal'] },
          date: { $lt: expiry },
        }));
        const unused = round(Math.max(0, carried - Math.max(0, usedBefore)));
        if (unused > 0) {
          await add(
            person._id,
            policy,
            {
              year,
              kind: 'expiry',
              days: -unused,
              date: expiry,
              key: `carryexpiry:${year}`,
              note: 'Carried-over days not used in time',
            },
            null,
            known,
          );
        }
      }
    }
  }

  const firstMonth = year === startYear ? start.getUTCMonth() : 0;
  if (policy.accrual === 'yearly') {
    const months = 12 - firstMonth;
    // Prorated to the nearest half day in the joining year
    const days =
      year === startYear
        ? Math.round(((policy.entitlementDays * months) / 12) * 2) / 2
        : policy.entitlementDays;
    await add(
      person._id,
      policy,
      {
        year,
        kind: 'accrual',
        days,
        date: year === startYear ? start : utc(year, 0),
        key: `accrual:${year}`,
      },
      null,
      known,
    );
  } else {
    const lastMonth = asOf.getUTCFullYear() === year ? asOf.getUTCMonth() : 11;
    for (let m = firstMonth; m <= lastMonth; m += 1) {
      await add(
        person._id,
        policy,
        {
          year,
          kind: 'accrual',
          // Rounded running total, so twelve months add up to exactly the
          // entitlement (20 → 1.67, 1.66, 1.67, …)
          days: monthlyShare(policy.entitlementDays, m),
          date: utc(year, m),
          key: `accrual:${year}-${String(m + 1).padStart(2, '0')}`,
        },
        null,
        known,
      );
    }
  }
};

export interface Balance {
  leaveType: string;
  name: string;
  accrual: string;
  year: number;
  /** Everything credited this year: accrual, carry-in, adjustments */
  credited: number;
  carriedOver: number;
  carryExpiresAt: string | null;
  used: number;
  /** Days in requests still waiting for approval */
  pending: number;
  /** What can still be requested: balance minus pending */
  available: number;
  /** Ledger total (before pending) */
  balance: number;
}

const pendingDays = async (staff: unknown, code: string, year: number) => {
  const rows = await Leave.find({
    staff,
    leaveType: code,
    status: 'pending',
    startDate: { $gte: utc(year, 0), $lt: utc(year + 1, 0) },
  })
    .select('days')
    .lean();
  return round(rows.reduce((s, r) => s + (r.days ?? 0), 0));
};

export const balanceFor = async (
  person: Person,
  policy: PolicyDoc,
  year = workDateOf(new Date()).getUTCFullYear(),
): Promise<Balance> => {
  await ensureYear(person, policy, year);
  const entries = await LeaveLedger.find({
    staff: person._id,
    leaveType: policy.code,
    year,
  }).lean();
  const total = (kinds: LedgerKind[]) =>
    round(entries.filter((e) => kinds.includes(e.kind)).reduce((s, e) => s + e.days, 0));
  const balance = round(entries.reduce((s, e) => s + e.days, 0));
  const pending = await pendingDays(person._id, policy.code, year);
  // Carried days still usable: carried in, less any that lapsed this year
  // (the only expiry entries inside a year are carry-over lapses)
  const carriedOver = round(Math.max(0, total(['carry_in', 'expiry'])));
  const carryExpiry = policy.carryOverExpiryMonth
    ? utc(year, policy.carryOverExpiryMonth - 1)
    : null;
  return {
    leaveType: policy.code,
    name: policy.name,
    accrual: policy.accrual,
    year,
    credited: total(['accrual', 'adjustment']),
    carriedOver,
    carryExpiresAt:
      carriedOver > 0 && carryExpiry && carryExpiry > workDateOf(new Date())
        ? carryExpiry.toISOString()
        : null,
    used: -total(['usage', 'reversal']),
    pending,
    available: round(balance - pending),
    balance,
  };
};

/** Balances for every tracked type this person can use. */
export const balancesFor = async (staffId: Id, year?: number) => {
  const person = await Staff.findById(staffId)
    .select('startDate createdAt gender employmentStage status')
    .lean();
  if (!person) return [];
  const policies = await listPolicies();
  const out: Array<Balance & { eligible: boolean; reason?: string }> = [];
  for (const policy of policies) {
    if (policy.accrual === 'none') continue;
    const e = eligibility(policy, person);
    if (!e.ok && policy.gender !== 'any') continue; // not shown at all
    out.push({
      ...(await balanceFor(person, policy, year)),
      eligible: e.ok,
      ...(e.ok ? {} : { reason: e.reason }),
    });
  }
  return out;
};

/** Split leave days across calendar years (a leave over New Year). */
export const daysByYear = (dates: Date[]) => {
  const map = new Map<number, number>();
  for (const d of dates)
    map.set(d.getUTCFullYear(), (map.get(d.getUTCFullYear()) ?? 0) + 1);
  return map;
};

/** Record the days an approved leave uses. Idempotent per leave and year. */
export const recordUsage = async (
  leave: { _id: unknown; staff: unknown; startDate: Date },
  policy: PolicyDoc,
  perYear: Map<number, number>,
  session: ClientSession | null,
) => {
  if (policy.accrual === 'none') return;
  for (const [year, days] of perYear) {
    await add(
      leave.staff,
      policy,
      {
        year,
        kind: 'usage',
        days: -days,
        date:
          year === leave.startDate.getUTCFullYear()
            ? workDateOf(leave.startDate)
            : utc(year, 0),
        key: `usage:${leave._id}:${year}`,
        leave: leave._id,
      },
      session,
    );
  }
};

/** Give back days (cancelled or recalled leave). Idempotent per leave, year and tag. */
export const recordReversal = async (
  leave: { _id: unknown; staff: unknown },
  policy: PolicyDoc,
  perYear: Map<number, number>,
  tag: string,
  note: string,
  session: ClientSession | null,
) => {
  if (policy.accrual === 'none') return;
  for (const [year, days] of perYear) {
    if (days <= 0) continue;
    await add(
      leave.staff,
      policy,
      {
        year,
        kind: 'reversal',
        days,
        date: utc(year, 0),
        key: `${tag}:${leave._id}:${year}`,
        leave: leave._id,
        note,
      },
      session,
    );
  }
};

/** HR adjustment (positive or negative), audited by the caller. */
export const adjustBalance = async (
  staffId: Id,
  policy: PolicyDoc,
  days: number,
  note: string,
  by: { id: string; name: string },
  session: ClientSession | null = null,
) => {
  const today = workDateOf(new Date());
  await add(
    staffId,
    policy,
    { year: today.getUTCFullYear(), kind: 'adjustment', days, date: today, note, by },
    session,
  );
};

/** Ledger rows for a person, type and year (newest first). */
export const ledgerFor = (staffId: Id, code: string, year: number) =>
  LeaveLedger.find({ staff: staffId, leaveType: code, year })
    .sort({ date: -1, createdAt: -1 })
    .lean();

/**
 * What can be requested for days in `year` up to `until`: today's
 * available balance plus what will have accrued by then (nothing is written
 * for the future). A future year's carry-over isn't known yet, so it's left
 * out (the safe side).
 */
export const projectedAvailable = async (
  person: Person,
  policy: PolicyDoc,
  year: number,
  until: Date,
): Promise<number> => {
  const today = workDateOf(new Date());
  const todayYear = today.getUTCFullYear();
  const b = await balanceFor(person, policy, year);
  if (policy.accrual === 'none' || year < todayYear) return b.available;
  if (policy.gender !== 'any' && person.gender !== policy.gender) return b.available;
  const start = await startOf(person);
  const startYear = start.getUTCFullYear();
  if (year < startYear) return b.available;

  let extra = 0;
  if (policy.accrual === 'monthly') {
    const from =
      year === todayYear
        ? today.getUTCMonth() + 1
        : year === startYear
          ? start.getUTCMonth()
          : 0;
    const to = until.getUTCFullYear() === year ? until.getUTCMonth() : 11;
    const months = Math.max(0, to - from + 1);
    extra =
      months > 0
        ? round((policy.entitlementDays * (from + months)) / 12) -
          round((policy.entitlementDays * from) / 12)
        : 0;
  } else if (year > todayYear) {
    extra =
      year === startYear
        ? Math.round(((policy.entitlementDays * (12 - start.getUTCMonth())) / 12) * 2) / 2
        : policy.entitlementDays;
  }
  return round(b.available + extra);
};
