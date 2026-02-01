import express from 'express';
import {
  generatePayroll,
  markSalaryPaid,
  getStaffPayroll,
  getAllPayrolls,
  getAllSalaryHistory,
} from '../controllers/payrollController.js';
import isAdmin from '../middleware/isAdmin.js';
import isStaff from '../middleware/isStaff.js';

const router = express.Router();

// Admin
router.post('/generate', isAdmin, generatePayroll);
router.put('/:payrollId/pay', isAdmin, markSalaryPaid);
router.get('/all', isAdmin, getAllPayrolls);
router.get('/salary-history', isAdmin, getAllSalaryHistory);

// Staff
router.get('/:staffId', isStaff, getStaffPayroll);

export default router;
