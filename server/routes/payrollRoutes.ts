import express from 'express';
import {
  generatePayroll,
  markSalaryPaid,
  getStaffPayroll,
  getAllPayrolls,
  getAllSalaryHistory,
  getMyDeductions,
} from '../controllers/payrollController.js';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { generatePayrollSchema, markPaidSchema } from '../validation/miscSchemas.js';

const router = express.Router();

// Admin
router.post(
  '/generate',
  authorize('payroll:manage'),
  validate(generatePayrollSchema),
  generatePayroll,
);
router.put(
  '/:payrollId/pay',
  authorize('payroll:manage'),
  validate(markPaidSchema),
  markSalaryPaid,
);
router.get('/all', authorize('payroll:read'), getAllPayrolls);
router.get('/salary-history', authorize('payroll:read'), getAllSalaryHistory);

// Staff (own records only) [SEC-04]
router.get('/me', isStaff, getStaffPayroll);
router.get('/me/deductions', isStaff, getMyDeductions);
// Deprecated: kept for older clients; returns 403 unless :staffId is the caller
router.get('/:staffId', isStaff, getStaffPayroll);

export default router;
