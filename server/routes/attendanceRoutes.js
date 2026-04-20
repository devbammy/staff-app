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
router.post('/today', isStaff, getTodayAttendance);
router.get('/my-attendance', isStaff, getMyAttendance);

router.get('/attendances', isAdmin, getAllAttendances);
router.get('/export', isAdmin, exportFilteredAttendance);

export default router;
