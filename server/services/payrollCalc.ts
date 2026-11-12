/**
 * Payslip arithmetic [3.4]. Pure functions: no database, so every rule can
 * be unit-tested. Amounts are naira, rounded to kobo at each line.
 *
 * PAYE (monthly): tax on the annualised regular taxable pay, divided by 12,
 * plus the extra annual tax a one-off item (bonus) causes this month, so a
 * bonus isn't taxed as if it were paid every month.
 */
export interface Band {
  upTo: number | null;
  rate: number;
}

export interface StatutoryRules {
  payeBands: Band[];
  reliefs: {
    pensionDeductible: boolean;
    nhfDeductible: boolean;
    rentReliefRate: number;
    rentReliefCap: number;
  };
  pension: { enabled: boolean; employeeRate: number; employerRate: number };
  nhf: { enabled: boolean; rate: number };
  nsitf: { enabled: boolean; employerRate: number };
  overtime: { enabled: boolean; multiplier: number; hoursPerDay: number };
  defaultSplit: { basic: number; housing: number; transport: number };
}

export interface Structure {
  basic: number;
  housing: number;
  transport: number;
  allowances: Array<{ name: string; amount: number; taxable?: boolean }>;
  annualRent?: number;
}

export interface Line {
  code: string;
  label: string;
  amount: number;
  taxable?: boolean;
  ref?: unknown;
}

export interface Inputs {
  structure: Structure;
  rules: StatutoryRules;
  /** Working days in the month for this person (for daily and hourly rates) */
  workingDays: number;
  unpaidLeaveDays?: number;
  /** Approved overtime minutes in the month */
  overtimeMinutes?: number;
  penalties?: Array<{ label: string; amount: number }>;
  loans?: Array<{ id: unknown; label: string; amount: number }>;
  items?: Array<{
    kind: 'bonus' | 'reimbursement' | 'allowance' | 'deduction';
    label: string;
    amount: number;
    taxable: boolean;
  }>;
}

export interface Result {
  earnings: Line[];
  deductions: Line[];
  employer: Line[];
  gross: number;
  taxableMonthly: number;
  paye: number;
  pension: number;
  nhf: number;
  totalDeductions: number;
  net: number;
  warnings: string[];
}

export const kobo = (n: number) => Math.round(n * 100) / 100;

/** Annual tax on an annual chargeable income, by bands. */
export const annualTax = (bands: Band[], income: number): number => {
  let tax = 0;
  let lower = 0;
  for (const band of bands) {
    if (income <= lower) break;
    const upper = band.upTo ?? Infinity;
    tax += (Math.min(income, upper) - lower) * band.rate;
    lower = upper;
  }
  return kobo(tax);
};

/** A plain monthly salary as a structure, using the default split. */
export const structureFromSalary = (
  salary: number,
  split: StatutoryRules['defaultSplit'],
): Structure => {
  const basic = kobo(salary * split.basic);
  const housing = kobo(salary * split.housing);
  // Transport takes the rounding remainder so the parts add up exactly
  const transport = kobo(salary - basic - housing);
  return { basic, housing, transport, allowances: [] };
};

export const calculatePayslip = (input: Inputs): Result => {
  const { structure: s, rules } = input;
  const warnings: string[] = [];
  const earnings: Line[] = [
    { code: 'basic', label: 'Basic salary', amount: kobo(s.basic), taxable: true },
    {
      code: 'housing',
      label: 'Housing allowance',
      amount: kobo(s.housing),
      taxable: true,
    },
    {
      code: 'transport',
      label: 'Transport allowance',
      amount: kobo(s.transport),
      taxable: true,
    },
    ...s.allowances.map((a) => ({
      code: 'allowance',
      label: a.name,
      amount: kobo(a.amount),
      taxable: a.taxable !== false,
    })),
  ].filter((l) => l.amount !== 0);
  const monthlyStructure = kobo(earnings.reduce((sum, l) => sum + l.amount, 0));
  const workingDays = Math.max(1, input.workingDays);

  // Unpaid leave reduces pay at the daily rate
  if (input.unpaidLeaveDays) {
    const amount = kobo((monthlyStructure / workingDays) * input.unpaidLeaveDays);
    earnings.push({
      code: 'unpaid_leave',
      label: `Unpaid leave (${input.unpaidLeaveDays} day${input.unpaidLeaveDays === 1 ? '' : 's'})`,
      amount: -amount,
      taxable: true,
    });
  }
  if (rules.overtime.enabled && input.overtimeMinutes) {
    const hourly = monthlyStructure / (workingDays * rules.overtime.hoursPerDay);
    const hours = input.overtimeMinutes / 60;
    earnings.push({
      code: 'overtime',
      label: `Overtime (${Math.round(hours * 10) / 10} h)`,
      amount: kobo(hourly * hours * rules.overtime.multiplier),
      taxable: true,
    });
  }
  const oneOff: Line[] = [];
  for (const item of input.items ?? []) {
    if (item.kind === 'deduction') continue;
    oneOff.push({
      code: item.kind,
      label: item.label,
      amount: kobo(item.amount),
      taxable: item.kind === 'reimbursement' ? false : item.taxable,
    });
  }
  earnings.push(...oneOff);

  const gross = kobo(earnings.reduce((sum, l) => sum + l.amount, 0));

  // Statutory contributions on the structure (basic + housing + transport)
  const pensionable = s.basic + s.housing + s.transport;
  const pension = rules.pension.enabled
    ? kobo(pensionable * rules.pension.employeeRate)
    : 0;
  const employerPension = rules.pension.enabled
    ? kobo(pensionable * rules.pension.employerRate)
    : 0;
  const nhf = rules.nhf.enabled ? kobo(s.basic * rules.nhf.rate) : 0;

  // PAYE
  const taxableOf = (lines: Line[]) =>
    lines.filter((l) => l.taxable).reduce((sum, l) => sum + l.amount, 0);
  const regularTaxable = taxableOf(earnings.filter((l) => !oneOff.includes(l)));
  const oneOffTaxable = taxableOf(oneOff);
  const annualReliefs =
    (rules.reliefs.pensionDeductible ? pension * 12 : 0) +
    (rules.reliefs.nhfDeductible ? nhf * 12 : 0) +
    Math.min(
      (s.annualRent ?? 0) * rules.reliefs.rentReliefRate,
      rules.reliefs.rentReliefCap,
    );
  const annualRegular = Math.max(0, regularTaxable * 12 - annualReliefs);
  const regularTax = annualTax(rules.payeBands, annualRegular);
  const extraTax =
    oneOffTaxable > 0
      ? annualTax(rules.payeBands, annualRegular + oneOffTaxable) - regularTax
      : 0;
  const paye = kobo(regularTax / 12 + extraTax);

  const deductions: Line[] = [];
  if (paye) deductions.push({ code: 'paye', label: 'PAYE tax', amount: paye });
  if (pension)
    deductions.push({ code: 'pension', label: 'Pension (employee)', amount: pension });
  if (nhf) deductions.push({ code: 'nhf', label: 'National Housing Fund', amount: nhf });
  for (const p of input.penalties ?? []) {
    deductions.push({ code: 'penalty', label: p.label, amount: kobo(p.amount) });
  }
  for (const l of input.loans ?? []) {
    deductions.push({ code: 'loan', label: l.label, amount: kobo(l.amount), ref: l.id });
  }
  for (const item of input.items ?? []) {
    if (item.kind === 'deduction') {
      deductions.push({
        code: 'deduction',
        label: item.label,
        amount: kobo(item.amount),
      });
    }
  }
  let totalDeductions = kobo(deductions.reduce((sum, l) => sum + l.amount, 0));
  let net = kobo(gross - totalDeductions);
  if (net < 0) {
    warnings.push(
      'Deductions are more than pay this month. Net pay is set to ₦0; review the loan and penalty lines.',
    );
    net = 0;
    totalDeductions = gross;
  }

  const employer: Line[] = [];
  if (employerPension)
    employer.push({
      code: 'pension_employer',
      label: 'Pension (employer)',
      amount: employerPension,
    });
  if (rules.nsitf.enabled) {
    employer.push({
      code: 'nsitf',
      label: 'NSITF (employer)',
      amount: kobo(gross * rules.nsitf.employerRate),
    });
  }

  return {
    earnings,
    deductions,
    employer,
    gross,
    taxableMonthly: kobo(regularTaxable + oneOffTaxable),
    paye,
    pension,
    nhf,
    totalDeductions,
    net,
    warnings,
  };
};
