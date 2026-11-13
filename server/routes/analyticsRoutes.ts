import express from 'express';
import { z } from 'zod';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate, { nonEmpty, objectId } from '../middleware/validate.js';
import * as c from '../controllers/analyticsController.js';

/**
 * Reports and analytics [3.9]. The HR report and schedules need
 * `reports:read` (payroll figures also need `payroll:read`). Department
 * dashboards are open to team leads for the department they lead; the
 * controller checks that.
 */
const router = express.Router();
const reports = authorize('reports:read');

const scheduleSchema = z
  .object({
    name: nonEmpty(80),
    report: z.enum(['hr', 'department']),
    department: z.union([objectId, z.null()]).optional(),
    frequency: z.enum(['weekly', 'monthly']),
    weekday: z.number().int().min(1).max(7).default(1),
    monthDay: z.number().int().min(1).max(28).default(1),
    months: z.number().int().min(1).max(24).default(6),
    format: z.enum(['xlsx', 'pdf']).default('xlsx'),
    recipients: z.array(objectId).min(1, 'Add at least one person').max(30),
  })
  .refine((v) => v.report !== 'department' || v.department, {
    message: 'Choose a department',
    path: ['department'],
  });

router.get('/hr', reports, c.hr);
router.get('/hr/export', reports, c.exportHr);
router.get('/departments', isStaff, c.departments);
router.get('/departments/:id', isStaff, c.department);
router.get('/departments/:id/export', isStaff, c.exportDepartment);

router.get('/schedules', reports, c.listSchedules);
router.post('/schedules', reports, validate(scheduleSchema), c.createSchedule);
router.put('/schedules/:id', reports, validate(scheduleSchema), c.updateSchedule);
router.post('/schedules/:id/stop', reports, c.stopSchedule);
router.post('/schedules/:id/send', reports, c.sendNow);

export default router;
