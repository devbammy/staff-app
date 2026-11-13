import type { Request } from 'express';
import Department from '../models/Department.js';
import ReportSchedule from '../models/ReportSchedule.js';
import Staff from '../models/Staff.js';
import { AppError } from '../lib/errors.js';
import { sendEmail } from '../lib/email.js';
import { runOnce } from '../lib/jobs.js';
import { logger } from '../lib/logger.js';
import { hasPermission } from '../lib/permissions.js';
import { LAGOS_TZ } from '../lib/time.js';
import { recordAudit } from './auditService.js';
import { departmentDashboard, hrDashboard } from './analyticsService.js';
import {
  COMPANY,
  departmentPdf,
  departmentWorkbook,
  hrPdf,
  hrWorkbook,
} from './reportExportService.js';
import type { Id } from '../types/common.js';

/**
 * Scheduled email reports [3.9]. Who may receive one is checked when it's
 * saved and again when it's sent (people change roles): the HR report
 * needs `reports:read`; a department report also goes to that department's
 * team lead. Payroll figures are included only if every recipient has
 * `payroll:read`.
 */
type AdminRole = 'super_admin' | 'hr_admin' | 'finance' | null | undefined;
type ScheduleDoc = InstanceType<typeof ReportSchedule>;

const canReceive = async (
  person: { _id: unknown; adminRole?: AdminRole },
  report: 'hr' | 'department',
  departmentId?: unknown,
) => {
  if (hasPermission(person.adminRole, 'reports:read')) return true;
  if (report !== 'department' || !departmentId) return false;
  return Boolean(await Department.exists({ _id: departmentId, teamLead: person._id }));
};

const recipientsOf = async (ids: unknown[]) =>
  Staff.find({ _id: { $in: ids }, status: { $ne: 'terminated' } })
    .select('name email adminRole')
    .lean();

export interface ScheduleInput {
  name: string;
  report: 'hr' | 'department';
  department?: string | null;
  frequency: 'weekly' | 'monthly';
  weekday: number;
  monthDay: number;
  months: number;
  format: 'xlsx' | 'pdf';
  recipients: string[];
}

const check = async (input: ScheduleInput) => {
  if (input.report === 'department') {
    if (!input.department || !(await Department.exists({ _id: input.department }))) {
      throw new AppError('Choose a department');
    }
  }
  const people = await recipientsOf(input.recipients);
  if (!people.length) throw new AppError('Add at least one person to send it to');
  for (const p of people) {
    if (!(await canReceive(p as never, input.report, input.department))) {
      throw new AppError(`${p.name} isn’t allowed to see this report`);
    }
  }
};

export const createSchedule = async (req: Request, input: ScheduleInput) => {
  await check(input);
  const s = await ReportSchedule.create({
    ...input,
    department: input.report === 'department' ? input.department : null,
    createdBy: { id: req.staff!.id, name: req.staff!.name },
  });
  await recordAudit(req, {
    action: 'report_schedule.create',
    entity: { type: 'ReportSchedule', id: s._id, label: s.name },
    after: { report: s.report, frequency: s.frequency, recipients: s.recipients.length },
  });
  return s;
};

export const updateSchedule = async (req: Request, id: Id, input: ScheduleInput) => {
  const s = await ReportSchedule.findById(id);
  if (!s) throw new AppError('Schedule not found', 404);
  await check(input);
  const before = {
    frequency: s.frequency,
    recipients: s.recipients.length,
    active: s.active,
  };
  s.set({
    ...input,
    department: input.report === 'department' ? input.department : null,
    active: true,
  });
  await s.save();
  await recordAudit(req, {
    action: 'report_schedule.update',
    entity: { type: 'ReportSchedule', id: s._id, label: s.name },
    before,
    after: { frequency: s.frequency, recipients: s.recipients.length, active: true },
  });
  return s;
};

export const stopSchedule = async (req: Request, id: Id) => {
  const s = await ReportSchedule.findById(id);
  if (!s) throw new AppError('Schedule not found', 404);
  s.active = false;
  await s.save();
  await recordAudit(req, {
    action: 'report_schedule.stop',
    entity: { type: 'ReportSchedule', id: s._id, label: s.name },
  });
};

/** Build one report file. */
export const buildReport = async (
  opts: {
    report: 'hr' | 'department';
    department?: unknown;
    months: number;
    format: 'xlsx' | 'pdf';
    includePayroll: boolean;
  },
  now = new Date(),
) => {
  const ext = opts.format;
  const day = now.toISOString().slice(0, 10);
  if (opts.report === 'hr') {
    const data = await hrDashboard({
      months: opts.months,
      includePayroll: opts.includePayroll,
      now,
    });
    return {
      buffer: ext === 'xlsx' ? await hrWorkbook(data) : await hrPdf(data),
      filename: `HR report ${day}.${ext}`,
      title: 'HR report',
    };
  }
  const data = await departmentDashboard(opts.department as Id, {
    months: opts.months,
    now,
  });
  if (!data) throw new AppError('Department not found', 404);
  return {
    buffer: ext === 'xlsx' ? await departmentWorkbook(data) : await departmentPdf(data),
    filename: `${data.department.name} report ${day}.${ext}`.replace(/[^\w .-]/g, ''),
    title: `${data.department.name} team report`,
  };
};

/** Email one schedule now. Recipients who've lost access are skipped. */
export const sendSchedule = async (s: ScheduleDoc, now = new Date()) => {
  const people = await recipientsOf(s.recipients);
  const allowed = [];
  for (const p of people)
    if (await canReceive(p as never, s.report as 'hr', s.department)) allowed.push(p);
  if (!allowed.length) return 0;
  const includePayroll = allowed.every((p) =>
    hasPermission(p.adminRole as AdminRole, 'payroll:read'),
  );
  const file = await buildReport(
    {
      report: s.report as 'hr',
      department: s.department,
      months: s.months,
      format: s.format as 'xlsx',
      includePayroll,
    },
    now,
  );
  for (const p of allowed) {
    await sendEmail({
      to: p.email,
      subject: `${file.title}: ${now.toISOString().slice(0, 10)}`,
      text: `Hello ${p.name.split(' ')[0]},\n\nYour ${s.frequency} ${file.title.toLowerCase()} ("${s.name}") is attached.\n\nYou get this because you're on the list in StarTech Staff → Reports. Ask HR to change it.\n\n${COMPANY}`,
      attachments: [{ filename: file.filename, content: file.buffer }],
    });
  }
  s.lastSentAt = now;
  await s.save();
  return allowed.length;
};

const lagosWeekdayAndDay = (now: Date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LAGOS_TZ,
    weekday: 'short',
    day: 'numeric',
    hour: '2-digit',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekday =
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
  return {
    weekday,
    day: Number(get('day')),
    hour: Number(get('hour')),
    key: `${get('year')}-${get('month')}-${String(get('day')).padStart(2, '0')}`,
  };
};

export const isDue = (
  s: { frequency: string; weekday?: number | null; monthDay?: number | null },
  now = new Date(),
) => {
  const l = lagosWeekdayAndDay(now);
  if (l.hour < 7) return false;
  return s.frequency === 'weekly' ? l.weekday === s.weekday : l.day === s.monthDay;
};

/** The hourly job: send each due schedule once per day. */
export const runDueSchedules = async (now = new Date()) => {
  const key = lagosWeekdayAndDay(now).key;
  let sent = 0;
  for (const s of await ReportSchedule.find({ active: true })) {
    if (!isDue(s, now)) continue;
    try {
      const outcome = await runOnce(`report-schedule:${s._id}`, key, () =>
        sendSchedule(s, now),
      );
      if ('result' in outcome) sent += 1;
    } catch (err) {
      logger.error({ err, schedule: String(s._id) }, 'Scheduled report failed');
    }
  }
  return sent;
};
