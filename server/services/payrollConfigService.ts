import type { Request } from 'express';
import PayrollConfig from '../models/PayrollConfig.js';
import { AppError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';
import type { StatutoryRules } from './payrollCalc.js';

/**
 * Statutory payroll rules, versioned [3.4].
 *
 * The starting values follow our reading of the law in force from January
 * 2026 and MUST be checked by the company's accountant before the first real
 * payroll: no run can be approved until a version is confirmed.
 * - PAYE: Nigeria Tax Act 2025 bands on annual chargeable income:
 *   first ₦800,000 at 0%, next ₦2.2m at 15%, next ₦9m at 18%,
 *   next ₦13m at 21%, next ₦25m at 23%, above ₦50m at 25%.
 *   Reliefs: employee pension and NHF; rent relief of 20% of declared annual
 *   rent, up to ₦500,000.
 * - Pension Reform Act 2014: employee 8%, employer 10% of basic + housing +
 *   transport.
 * - National Housing Fund: 2.5% of basic.
 * - NSITF: employer 1% of monthly gross.
 */
export const DEFAULT_RULES: StatutoryRules & { taxLawLabel: string } = {
  taxLawLabel: 'Nigeria Tax Act 2025 (from January 2026)',
  payeBands: [
    { upTo: 800_000, rate: 0 },
    { upTo: 3_000_000, rate: 0.15 },
    { upTo: 12_000_000, rate: 0.18 },
    { upTo: 25_000_000, rate: 0.21 },
    { upTo: 50_000_000, rate: 0.23 },
    { upTo: null, rate: 0.25 },
  ],
  reliefs: {
    pensionDeductible: true,
    nhfDeductible: true,
    rentReliefRate: 0.2,
    rentReliefCap: 500_000,
  },
  pension: { enabled: true, employeeRate: 0.08, employerRate: 0.1 },
  nhf: { enabled: true, rate: 0.025 },
  nsitf: { enabled: true, employerRate: 0.01 },
  overtime: { enabled: false, multiplier: 1.5, hoursPerDay: 8 },
  defaultSplit: { basic: 0.5, housing: 0.3, transport: 0.2 },
};

const plain = (doc: unknown) => {
  const o = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
  for (const k of ['_id', '__v', 'organization', 'createdAt', 'updatedAt']) delete o[k];
  return o;
};

/** Every version, newest first; version 1 is created from the defaults. */
export const listConfigs = async () => {
  if (!(await PayrollConfig.exists({}))) {
    try {
      await PayrollConfig.create({
        version: 1,
        effectiveFrom: '2026-01',
        ...DEFAULT_RULES,
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  return PayrollConfig.find().sort({ version: -1 }).lean();
};

/** The version that applies to a month: latest effectiveFrom ≤ month. */
export const configFor = async (month: string) => {
  const all = await listConfigs();
  const applicable = all
    .filter((c) => c.effectiveFrom <= month)
    .sort((a, b) =>
      a.effectiveFrom === b.effectiveFrom
        ? b.version - a.version
        : b.effectiveFrom.localeCompare(a.effectiveFrom),
    );
  return applicable[0] ?? all[all.length - 1];
};

export type ConfigDoc = Awaited<ReturnType<typeof configFor>>;

/** Rules for the calculator from a stored version. */
export const rulesOf = (c: ConfigDoc): StatutoryRules =>
  plain({
    payeBands: c.payeBands,
    reliefs: c.reliefs,
    pension: c.pension,
    nhf: c.nhf,
    nsitf: c.nsitf,
    overtime: c.overtime,
    defaultSplit: c.defaultSplit,
  }) as unknown as StatutoryRules;

/** Save changes as a new, unconfirmed version. */
export const saveConfig = async (
  req: Request,
  input: StatutoryRules & { effectiveFrom: string; taxLawLabel?: string },
) => {
  const bands = input.payeBands;
  for (let i = 0; i < bands.length; i += 1) {
    const last = i === bands.length - 1;
    if (last ? bands[i].upTo !== null : bands[i].upTo === null) {
      throw new AppError('Only the last tax band can be open-ended');
    }
    if (i > 0 && !last && (bands[i].upTo ?? 0) <= (bands[i - 1].upTo ?? 0)) {
      throw new AppError('Tax bands must go up');
    }
  }
  const split = input.defaultSplit;
  if (Math.abs(split.basic + split.housing + split.transport - 1) > 0.0001) {
    throw new AppError('The default split must add up to 100%');
  }
  const latest = (await listConfigs())[0];
  const config = await PayrollConfig.create({
    ...input,
    version: latest.version + 1,
    createdBy: { id: req.staff!.id, name: req.staff!.name },
  });
  await recordAudit(req, {
    action: 'payroll_config.create',
    entity: { type: 'PayrollConfig', id: config._id, label: `Version ${config.version}` },
    before: plain(latest),
    after: plain(config.toObject()),
  });
  return config;
};

/** Finance records that an accountant has checked a version. */
export const confirmConfig = async (
  req: Request,
  version: number,
  note?: string | null,
) => {
  const config = await PayrollConfig.findOne({ version });
  if (!config) throw new AppError('Version not found', 404);
  if (config.confirmedAt) throw new AppError('This version is already confirmed');
  config.set({
    confirmedBy: { id: req.staff!.id, name: req.staff!.name },
    confirmedAt: new Date(),
    confirmationNote: note ?? undefined,
  });
  await config.save();
  await recordAudit(req, {
    action: 'payroll_config.confirm',
    entity: { type: 'PayrollConfig', id: config._id, label: `Version ${config.version}` },
    after: { confirmedBy: req.staff!.name, note: note ?? null },
  });
  return config;
};
