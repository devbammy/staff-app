import express from 'express';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import {
  clockIn,
  clockOut,
  getMyAttendance,
  getAllAttendances,
  exportFilteredAttendance,
  getTodayAttendance,
  getAttendancePolicy,
} from '../controllers/attendanceController.js';

const router = express.Router();

router.post('/clock-in', isStaff, clockIn);
router.post('/clock-out', isStaff, clockOut);
router.get('/policy', isStaff, getAttendancePolicy);
router.get('/today', isStaff, getTodayAttendance);
// Deprecated alias for older clients (a read should be GET) [UI-10]
router.post('/today', isStaff, getTodayAttendance);
router.get('/my-attendance', isStaff, getMyAttendance);

router.get('/attendances', authorize('attendance:read'), getAllAttendances);
router.get('/export', authorize('attendance:read'), exportFilteredAttendance);

export default router;
