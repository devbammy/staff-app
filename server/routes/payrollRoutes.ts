import express from 'express';
import {
  generatePayroll,
  markSalaryPaid,
  getStaffPayroll,
  getAllPayrolls,
  getAllSalaryHistory,
  getMyDeductions,
} from '../controllers/payrollController.js';
import isAdmin from '../middleware/isAdmin.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { generatePayrollSchema, markPaidSchema } from '../validation/miscSchemas.js';

const router = express.Router();

// Admin
router.post('/generate', isAdmin, validate(generatePayrollSchema), generatePayroll);
router.put('/:payrollId/pay', isAdmin, validate(markPaidSchema), markSalaryPaid);
router.get('/all', isAdmin, getAllPayrolls);
router.get('/salary-history', isAdmin, getAllSalaryHistory);

// Staff (own records only) [SEC-04]
router.get('/me', isStaff, getStaffPayroll);
router.get('/me/deductions', isStaff, getMyDeductions);
// Deprecated: kept for older clients; returns 403 unless :staffId is the caller
router.get('/:staffId', isStaff, getStaffPayroll);

export default router;
