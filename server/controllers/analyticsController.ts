import type { Request, RequestHandler, Response } from 'express';
import Department from '../models/Department.js';
import ReportSchedule from '../models/ReportSchedule.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { recordAudit } from '../services/auditService.js';
import {
  departmentDashboard,
  hrDashboard,
  visibleDepartments,
} from '../services/analyticsService.js';
import * as schedules from '../services/reportScheduleService.js';

/** Reports and analytics [3.9]. */
const handle =
  (
    label: string,
    fn: (req: Request, res: Response) => Promise<unknown>,
  ): RequestHandler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      respondWithError(res, error, label);
    }
  };
const months = (req: Request, fallback: number) =>
  Math.min(Math.max(Number(req.query.months) || fallback, 1), 24);
const canReport = (req: Request) => hasPermission(req.staff!.adminRole, 'reports:read');
const canPay = (req: Request) => hasPermission(req.staff!.adminRole, 'payroll:read');

/** HR report data; payroll cost only for people who can see pay. */
export const hr = handle('HR dashboard', async (req, res) => {
  res.json({
    success: true,
    ...(await hrDashboard({ months: months(req, 12), includePayroll: canPay(req) })),
  });
});

/** HR or a team lead for the department they lead. */
const assertDepartment = async (req: Request, id: string) => {
  if (canReport(req)) return;
  if (!(await Department.exists({ _id: id, teamLead: req.staff!.id }))) {
    throw new AppError('Department not found', 404);
  }
};

export const departments = handle('Departments', async (req, res) => {
  res.json({
    success: true,
    departments: await visibleDepartments(req.staff!.id, canReport(req)),
  });
});

export const department = handle('Department dashboard', async (req, res) => {
  const id = String(req.params.id);
  await assertDepartment(req, id);
  const data = await departmentDashboard(id, { months: months(req, 6) });
  if (!data) throw new AppError('Department not found', 404);
  res.json({ success: true, ...data });
});

const sendFile = (
  res: Response,
  file: { buffer: Buffer; filename: string },
  format: string,
) => {
  res.setHeader(
    'Content-Type',
    format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
};

export const exportHr = handle('Export HR report', async (req, res) => {
  const format = req.query.format === 'pdf' ? 'pdf' : 'xlsx';
  const file = await schedules.buildReport({
    report: 'hr',
    months: months(req, 12),
    format,
    includePayroll: canPay(req),
  });
  await recordAudit(req, {
    action: 'report.export',
    entity: { type: 'Report', label: `HR report (${format})` },
  });
  sendFile(res, file, format);
});

export const exportDepartment = handle('Export department report', async (req, res) => {
  const id = String(req.params.id);
  await assertDepartment(req, id);
  const format = req.query.format === 'pdf' ? 'pdf' : 'xlsx';
  const file = await schedules.buildReport({
    report: 'department',
    department: id,
    months: months(req, 6),
    format,
    includePayroll: false,
  });
  await recordAudit(req, {
    action: 'report.export',
    entity: { type: 'Report', label: `${file.title} (${format})` },
  });
  sendFile(res, file, format);
});

// ---------- schedules ----------

export const listSchedules = handle('Report schedules', async (_req, res) => {
  const list = await ReportSchedule.find({ active: true })
    .populate('department', 'name')
    .populate('recipients', 'name')
    .sort({ createdAt: -1 })
    .lean();
  res.json({ success: true, schedules: list });
});
export const createSchedule = handle('New schedule', async (req, res) => {
  res
    .status(201)
    .json({ success: true, schedule: await schedules.createSchedule(req, req.body) });
});
export const updateSchedule = handle('Update schedule', async (req, res) => {
  res.json({
    success: true,
    schedule: await schedules.updateSchedule(req, String(req.params.id), req.body),
  });
});
export const stopSchedule = handle('Stop schedule', async (req, res) => {
  await schedules.stopSchedule(req, String(req.params.id));
  res.json({ success: true });
});
export const sendNow = handle('Send report now', async (req, res) => {
  const s = await ReportSchedule.findOne({ _id: String(req.params.id), active: true });
  if (!s) throw new AppError('Schedule not found', 404);
  const people = await schedules.sendSchedule(s);
  await recordAudit(req, {
    action: 'report_schedule.send_now',
    entity: { type: 'ReportSchedule', id: s._id, label: s.name },
    after: { people },
  });
  res.json({ success: true, people });
});
