import express from 'express';
import isStaff from '../middleware/isStaff.js';
import isAdmin from '../middleware/isAdmin.js';
import {
  clockIn,
  clockOut,
  getMyAttendance,
  getAllAttendances,
  exportFilteredAttendance,
  getTodayAttendance,
} from '../controllers/attendanceController.js';

const router = express.Router();

router.post('/clock-in', isStaff, clockIn);
router.post('/clock-out', isStaff, clockOut);
router.get('/today', isStaff, getTodayAttendance);
// Deprecated alias for older clients (a read should be GET) [UI-10]
router.post('/today', isStaff, getTodayAttendance);
router.get('/my-attendance', isStaff, getMyAttendance);

router.get('/attendances', isAdmin, getAllAttendances);
router.get('/export', isAdmin, exportFilteredAttendance);

export default router;
