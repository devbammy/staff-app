import type { Request } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import Staff, { EMPLOYMENT_TYPES } from '../models/Staff.js';
import Department from '../models/Department.js';
import { AppError } from '../lib/errors.js';
import { parseCsv, safeCell, toCsv } from '../lib/csv.js';
import { workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { setStaffDepartment } from './departmentService.js';
import { initialStage, recordHire } from './employmentService.js';

/**
 * Bulk people import and export [3.1]. One column layout for both, so an
 * export can be edited and imported elsewhere. Import is all-or-nothing:
 * if any row has a problem, nothing is created.
 */
const COLUMNS = [
  ['name', 'Name'],
  ['email', 'Email'],
  ['role', 'Role'],
  ['department', 'Department'],
  ['jobTitle', 'Job title'],
  ['grade', 'Grade'],
  ['employmentType', 'Employment type'],
  ['startDate', 'Start date'],
  ['probationEndDate', 'Probation end date'],
  ['managerEmail', 'Manager email'],
  ['workLocation', 'Work location'],
  ['phone', 'Phone'],
  ['gender', 'Gender'],
  ['salary', 'Salary'],
] as const;
type Key = (typeof COLUMNS)[number][0];

export const MAX_IMPORT_ROWS = 500;

const headerKey = (header: string): Key | undefined => {
  const h = header
    .trim()
    .toLowerCase()
    .replace(/[\s_*]+/g, ' ')
    .trim();
  return COLUMNS.find(
    ([key, label]) => label.toLowerCase() === h || key.toLowerCase() === h,
  )?.[0];
};

// ---------- reading ----------

const cellText = (value: ExcelJS.CellValue): string => {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((t) => t.text).join('');
    if ('text' in value) return String(value.text);
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    return '';
  }
  return String(value);
};

const readRows = async (file: {
  buffer: Buffer;
  originalname: string;
}): Promise<string[][]> => {
  if (/\.xlsx$/i.test(file.originalname)) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.buffer as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values: string[] = [];
      for (let c = 1; c <= sheet.columnCount; c += 1)
        values.push(cellText(row.getCell(c).value).trim());
      rows.push(values);
    });
    return rows.filter((r) => r.some((v) => v !== ''));
  }
  return parseCsv(file.buffer.toString('utf8'));
};

// ---------- row validation ----------

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined);

/** YYYY-MM-DD or DD/MM/YYYY → work date (UTC midnight). */
const dateCell = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (!v) return undefined;
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    let y: number, mo: number, d: number;
    if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v)))
      [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else {
      ctx.addIssue({ code: 'custom', message: `"${v}" isn't a date (use YYYY-MM-DD)` });
      return z.NEVER;
    }
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
      ctx.addIssue({ code: 'custom', message: `"${v}" isn't a real date` });
      return z.NEVER;
    }
    return date;
  });

const ROLE_ALIASES: Record<string, 'staff' | 'manager' | 'siwes'> = {
  '': 'staff',
  staff: 'staff',
  manager: 'manager',
  'team lead': 'manager',
  lead: 'manager',
  siwes: 'siwes',
  intern: 'siwes',
  'siwes / intern': 'siwes',
};

const rowSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().toLowerCase().email('Email is missing or invalid'),
  role: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => v in ROLE_ALIASES, 'Role must be staff, team lead or SIWES')
    .transform((v) => ROLE_ALIASES[v]),
  department: text(100),
  jobTitle: text(120),
  grade: text(40),
  employmentType: z
    .string()
    .transform((v) =>
      v
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_'),
    )
    .refine(
      (v) => v === '' || (EMPLOYMENT_TYPES as readonly string[]).includes(v),
      'Employment type must be full time, part time, contract or intern',
    )
    .transform((v) => (v || undefined) as (typeof EMPLOYMENT_TYPES)[number] | undefined),
  startDate: dateCell,
  probationEndDate: dateCell,
  managerEmail: z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      (v) => v === '' || z.string().email().safeParse(v).success,
      'Manager email is invalid',
    )
    .transform((v) => v || undefined),
  workLocation: text(120),
  phone: text(30),
  gender: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => ['', 'male', 'female'].includes(v), 'Gender must be male or female')
    .transform((v) => (v || undefined) as 'male' | 'female' | undefined),
  salary: z
    .string()
    .transform((v) => v.replace(/[₦,\s]/g, ''))
    .refine(
      (v) => v === '' || (/^\d+(\.\d+)?$/.test(v) && Number(v) <= 1e10),
      'Salary must be a number',
    )
    .transform((v) => (v ? Number(v) : 0)),
});
type Row = z.infer<typeof rowSchema>;

export interface ImportRowResult {
  row: number;
  name: string;
  email: string;
  errors: string[];
}

export const importPeople = async (
  req: Request,
  file: { buffer: Buffer; originalname: string },
  options: { dryRun: boolean; temporaryPassword: string },
) => {
  const raw = await readRows(file);
  if (raw.length < 2) throw new AppError('The file has no rows under the header');

  const header = raw[0].map(headerKey);
  for (const required of ['name', 'email'] as const) {
    if (!header.includes(required)) {
      throw new AppError(
        `The header row needs a "${required === 'name' ? 'Name' : 'Email'}" column`,
      );
    }
  }
  const body = raw.slice(1);
  if (body.length > MAX_IMPORT_ROWS) {
    throw new AppError(`Import up to ${MAX_IMPORT_ROWS} people at a time`);
  }

  const [departments, existing] = await Promise.all([
    Department.find().select('name').lean(),
    Staff.find().select('email status').lean(),
  ]);
  const deptByName = new Map(
    departments.map((d) => [d.name.trim().toLowerCase(), d._id]),
  );
  const existingByEmail = new Map(existing.map((s) => [s.email.toLowerCase(), s]));

  const results: ImportRowResult[] = [];
  const valid: Array<{ index: number; data: Row }> = [];
  const seen = new Map<string, number>();

  body.forEach((cells, i) => {
    const sheetRow = i + 2;
    const record: Record<string, string> = Object.fromEntries(
      COLUMNS.map(([k]) => [k, '']),
    );
    header.forEach((key, c) => {
      if (key) record[key] = (cells[c] ?? '').trim();
    });
    const parsed = rowSchema.safeParse(record);
    const errors = parsed.success ? [] : parsed.error.issues.map((x) => x.message);
    if (parsed.success) {
      const d = parsed.data;
      if (existingByEmail.has(d.email))
        errors.push('Someone with this email already exists');
      if (seen.has(d.email)) errors.push(`Same email as row ${seen.get(d.email)}`);
      if (d.department && !deptByName.has(d.department.toLowerCase())) {
        errors.push(`No department called "${d.department}"`);
      }
      if (d.managerEmail) {
        const inDb = existingByEmail.get(d.managerEmail);
        const inFile = body.some(
          (other, j) =>
            j !== i &&
            other[header.indexOf('email')]?.trim().toLowerCase() === d.managerEmail,
        );
        if (d.managerEmail === d.email) errors.push('Someone can’t be their own manager');
        else if (inDb ? inDb.status === 'terminated' : !inFile) {
          errors.push(
            `Manager ${d.managerEmail} isn't an active person here or in this file`,
          );
        }
      }
      seen.set(d.email, sheetRow);
      if (errors.length === 0) valid.push({ index: sheetRow, data: d });
    }
    results.push({
      row: sheetRow,
      name: record.name,
      email: record.email,
      errors,
    });
  });

  // Reporting lines inside the file must not loop (A → B → A)
  const managerOf = new Map(valid.map(({ data }) => [data.email, data.managerEmail]));
  for (const r of results) {
    const start = r.email.toLowerCase();
    let cursor = managerOf.get(start);
    for (let hops = 0; cursor && hops <= valid.length; hops += 1) {
      if (cursor === start) {
        r.errors.push('Reporting lines in this file go round in a circle');
        break;
      }
      cursor = managerOf.get(cursor);
    }
  }

  const failed = results.filter((r) => r.errors.length > 0).length;
  const summary = {
    total: results.length,
    valid: results.length - failed,
    failed,
    rows: results,
  };
  if (options.dryRun || failed > 0) {
    return { applied: false, dryRun: options.dryRun, created: 0, ...summary };
  }

  const created = await withTransaction(async (session) => {
    const ids = new Map<string, unknown>();
    for (const { data } of valid) {
      const [staff] = await Staff.create(
        [
          {
            name: data.name,
            email: data.email,
            password: options.temporaryPassword,
            mustChangePassword: true,
            role: data.role,
            jobTitle: data.jobTitle,
            grade: data.grade,
            employmentType: data.employmentType ?? null,
            startDate: data.startDate ?? workDateOf(new Date()),
            probationEndDate: data.probationEndDate,
            employmentStage: initialStage(data.probationEndDate),
            workLocation: data.workLocation,
            phone: data.phone,
            gender: data.gender,
            salary: data.salary,
          },
        ],
        { session },
      );
      ids.set(data.email, staff._id);
    }
    for (const { data } of valid) {
      const id = ids.get(data.email)!;
      const departmentId = data.department
        ? deptByName.get(data.department.toLowerCase())
        : null;
      if (departmentId) await setStaffDepartment(id as string, departmentId, session);
      if (data.managerEmail) {
        const managerId =
          ids.get(data.managerEmail) ?? existingByEmail.get(data.managerEmail)?._id;
        await Staff.updateOne(
          { _id: id },
          { manager: managerId },
          { session: session ?? undefined },
        );
      }
      const staff = (await Staff.findById(id).session(session))!;
      await recordHire(req, staff, session);
      await recordAudit(
        req,
        {
          action: 'staff.create',
          entity: { type: 'Staff', id: staff._id, label: staff.name },
          after: staff.toObject(),
          meta: { via: 'import' },
        },
        { session },
      );
    }
    return ids.size;
  });

  return { applied: true, dryRun: false, created, ...summary };
};

// ---------- export ----------

const ymd = (d: Date | null | undefined) =>
  d ? new Date(d).toISOString().slice(0, 10) : '';

const ROLE_LABEL: Record<string, string> = {
  staff: 'Staff',
  manager: 'Team lead',
  siwes: 'SIWES',
};
const TYPE_LABEL: Record<string, string> = {
  full_time: 'Full time',
  part_time: 'Part time',
  contract: 'Contract',
  intern: 'Intern',
};

export const exportPeople = async (format: 'csv' | 'xlsx', includeSalary: boolean) => {
  const people = await Staff.find({ role: { $ne: 'admin' } })
    .select(
      'name email role department jobTitle grade employmentType startDate probationEndDate manager workLocation phone gender salary status employmentStage',
    )
    .populate<{ department: { name: string } | null }>('department', 'name')
    .populate<{ manager: { email: string } | null }>('manager', 'email')
    .sort({ name: 1 })
    .lean();

  const columns = COLUMNS.filter(([key]) => includeSalary || key !== 'salary');
  const header = [...columns.map(([, label]) => label), 'Status', 'Employment stage'];
  const rows = people.map((p) => {
    const values: Record<Key, string | number> = {
      name: p.name,
      email: p.email,
      role: ROLE_LABEL[p.role ?? 'staff'] ?? p.role ?? '',
      department: p.department?.name ?? '',
      jobTitle: p.jobTitle ?? '',
      grade: p.grade ?? '',
      employmentType: p.employmentType ? TYPE_LABEL[p.employmentType] : '',
      startDate: ymd(p.startDate),
      probationEndDate: ymd(p.probationEndDate),
      managerEmail: p.manager?.email ?? '',
      workLocation: p.workLocation ?? '',
      phone: p.phone ?? '',
      gender: p.gender ?? '',
      salary: p.salary ?? 0,
    };
    return [
      ...columns.map(([key]) => values[key]),
      p.status === 'terminated' ? 'Left' : 'Active',
      p.employmentStage ?? (p.status === 'terminated' ? '' : 'confirmed'),
    ];
  });

  const stamp = ymd(workDateOf(new Date()));
  if (format === 'csv') {
    return {
      buffer: Buffer.from(toCsv([header, ...rows]), 'utf8'),
      filename: `people-${stamp}.csv`,
      contentType: 'text/csv; charset=utf-8',
    };
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('People');
  sheet.addRow(header).font = { bold: true };
  for (const r of rows)
    sheet.addRow(r.map((v) => (typeof v === 'string' ? safeCell(v) : v)));
  sheet.columns.forEach((c) => (c.width = 18));
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return {
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
    filename: `people-${stamp}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
};
