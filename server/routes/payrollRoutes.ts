import express from 'express';
import {
  approveHandler,
  bankScheduleHandler,
  cancelLoan,
  confirmConfigHandler,
  createItem,
  createLoan,
  createRunHandler,
  deleteItem,
  getAllPayrolls,
  getAllSalaryHistory,
  getMyDeductions,
  getPayslip,
  getRun,
  getStaffPayroll,
  getStructure,
  listConfigHandler,
  listItems,
  listLoans,
  listRuns,
  lockHandler,
  payslipPdfHandler,
  putStructure,
  recalculateHandler,
  reportHandler,
  saveConfigHandler,
  sendBackHandler,
  statutoryXlsxHandler,
  submitHandler,
} from '../controllers/payrollController.js';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import {
  configSchema,
  confirmSchema,
  loanSchema,
  lockSchema,
  payItemSchema,
  runCreateSchema,
  sendBackSchema,
  structureSchema,
} from '../validation/payrollSchemas.js';

const router = express.Router();

// ---- staff: own final payslips only [SEC-04] ----
router.get('/me', isStaff, getStaffPayroll);
router.get('/me/deductions', isStaff, getMyDeductions);
// Owner (final payslips) or payroll:read, checked in the handler
router.get('/payslips/:id', isStaff, getPayslip);
router.get('/payslips/:id/pdf', isStaff, payslipPdfHandler);

// ---- payroll runs [3.4] ----
router.get('/runs', authorize('payroll:read'), listRuns);
router.post(
  '/runs',
  authorize('payroll:manage'),
  validate(runCreateSchema),
  createRunHandler,
);
router.get('/runs/:id', authorize('payroll:read'), getRun);
router.post('/runs/:id/recalculate', authorize('payroll:manage'), recalculateHandler);
router.post('/runs/:id/submit', authorize('payroll:manage'), submitHandler);
router.post(
  '/runs/:id/send-back',
  authorize('payroll:manage'),
  validate(sendBackSchema),
  sendBackHandler,
);
router.post('/runs/:id/approve', authorize('payroll:manage'), approveHandler);
router.post(
  '/runs/:id/lock',
  authorize('payroll:manage'),
  validate(lockSchema),
  lockHandler,
);
router.get('/runs/:id/report', authorize('payroll:read'), reportHandler);
// Full account and statutory numbers
router.get(
  '/runs/:id/bank-schedule',
  authorize('payroll:manage', 'staff:sensitive'),
  bankScheduleHandler,
);
router.get('/runs/:id/statutory.xlsx', authorize('payroll:manage'), statutoryXlsxHandler);

// ---- tax and statutory rules ----
router.get('/config', authorize('payroll:read'), listConfigHandler);
router.post(
  '/config',
  authorize('payroll:manage'),
  validate(configSchema),
  saveConfigHandler,
);
router.post(
  '/config/:version/confirm',
  authorize('payroll:manage'),
  validate(confirmSchema),
  confirmConfigHandler,
);

// ---- loans, advances and one-off items ----
router.get('/loans', authorize('payroll:read'), listLoans);
router.post('/loans', authorize('payroll:manage'), validate(loanSchema), createLoan);
router.post('/loans/:id/cancel', authorize('payroll:manage'), cancelLoan);
router.get('/items', authorize('payroll:read'), listItems);
router.post('/items', authorize('payroll:manage'), validate(payItemSchema), createItem);
router.delete('/items/:id', authorize('payroll:manage'), deleteItem);

// ---- salary structure (finance or HR; checked in the handler) ----
router.get('/structure/:staffId', authorize(), getStructure);
router.put('/structure/:staffId', authorize(), validate(structureSchema), putStructure);

// ---- existing admin lists ----
router.get('/all', authorize('payroll:read'), getAllPayrolls);
router.get('/salary-history', authorize('payroll:read'), getAllSalaryHistory);

export default router;
