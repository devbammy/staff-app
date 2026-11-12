import express from 'express';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  clockIn,
  clockOut,
  getMyAttendance,
  getAllAttendances,
  exportFilteredAttendance,
  getTodayAttendance,
  getAttendancePolicy,
} from '../controllers/attendanceController.js';
import {
  approvalsSummary,
  archiveSchedule,
  assignSchedule,
  cancelCorrection,
  createCorrection,
  createHoliday,
  createKioskHandler,
  createSchedule,
  decideCorrectionHandler,
  decideOvertime,
  deleteHoliday,
  listCorrections,
  listHolidays,
  listKiosks,
  listOvertime,
  listSchedules,
  myCorrections,
  renameHoliday,
  revokeKiosk,
  seedHolidays,
  updateSchedule,
} from '../controllers/timeController.js';
import {
  assignScheduleSchema,
  correctionSchema,
  decisionSchema,
  holidayRenameSchema,
  holidaySchema,
  holidaySeedSchema,
  kioskSchema,
  scheduleSchema,
} from '../validation/attendanceSchemas.js';

const router = express.Router();

router.post('/clock-in', isStaff, clockIn);
router.post('/clock-out', isStaff, clockOut);
router.get('/policy', isStaff, getAttendancePolicy);
router.get('/today', isStaff, getTodayAttendance);
router.get('/my-attendance', isStaff, getMyAttendance);

router.get('/attendances', authorize('attendance:read'), getAllAttendances);
router.get('/export', authorize('attendance:read'), exportFilteredAttendance);

// ---- schedules [3.2] ----
router.get('/schedules', authorize('attendance:read'), listSchedules);
router.post(
  '/schedules',
  authorize('attendance:manage'),
  validate(scheduleSchema),
  createSchedule,
);
router.put(
  '/schedules/assign',
  authorize('attendance:manage'),
  validate(assignScheduleSchema),
  assignSchedule,
);
router.put(
  '/schedules/:id',
  authorize('attendance:manage'),
  validate(scheduleSchema),
  updateSchedule,
);
router.post('/schedules/:id/archive', authorize('attendance:manage'), archiveSchedule);

// ---- holidays ----
router.get('/holidays', isStaff, listHolidays);
router.post(
  '/holidays',
  authorize('attendance:manage'),
  validate(holidaySchema),
  createHoliday,
);
router.post(
  '/holidays/seed',
  authorize('attendance:manage'),
  validate(holidaySeedSchema),
  seedHolidays,
);
router.patch(
  '/holidays/:id',
  authorize('attendance:manage'),
  validate(holidayRenameSchema),
  renameHoliday,
);
router.delete('/holidays/:id', authorize('attendance:manage'), deleteHoliday);

// ---- reception kiosks ----
router.get('/kiosks', authorize('attendance:manage'), listKiosks);
router.post(
  '/kiosks',
  authorize('attendance:manage'),
  validate(kioskSchema),
  createKioskHandler,
);
router.post('/kiosks/:id/revoke', authorize('attendance:manage'), revokeKiosk);

// ---- corrections: staff ask; their team lead or HR decides ----
router.get('/corrections/mine', isStaff, myCorrections);
router.post('/corrections', isStaff, validate(correctionSchema), createCorrection);
router.post('/corrections/:id/cancel', isStaff, cancelCorrection);
router.get('/corrections', isStaff, listCorrections);
router.post(
  '/corrections/:id/decision',
  isStaff,
  validate(decisionSchema),
  decideCorrectionHandler,
);

// ---- overtime ----
router.get('/overtime', isStaff, listOvertime);
router.post(
  '/overtime/:attendanceId/decision',
  isStaff,
  validate(decisionSchema),
  decideOvertime,
);

// What's waiting for this team lead or HR person
router.get('/approvals', isStaff, approvalsSummary);

export default router;
