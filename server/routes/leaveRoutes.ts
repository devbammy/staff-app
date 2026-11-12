import express from 'express';
import {
  adjust,
  applyLeave,
  balancesOverview,
  cancelMyLeave,
  createPolicy,
  decideLeaveHandler,
  downloadAttachment,
  getAllLeaves,
  getMyBalances,
  getMyLeaves,
  getPolicies,
  leaveCalendar,
  leaveQueue,
  ledger,
  listAllPolicies,
  previewLeave,
  recallLeaveHandler,
  staffBalances,
  updateLeaveStatus,
  updatePolicy,
} from '../controllers/leaveController.js';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import { documentUpload } from '../config/multer.js';
import {
  adjustSchema,
  applyLeaveSchema,
  leaveDecisionSchema,
  leaveStatusSchema,
  policySchema,
  recallSchema,
} from '../validation/leaveSchemas.js';

const router = express.Router();

// ---- staff ----
router.get('/policies', isStaff, getPolicies);
router.get('/balances/me', isStaff, getMyBalances);
router.get('/preview', isStaff, previewLeave);
// JSON, or multipart with an `attachment` (sick note) [3.3]
router.post(
  '/apply',
  isStaff,
  documentUpload.single('attachment'),
  validate(applyLeaveSchema),
  applyLeave,
);
router.get('/my-leaves', isStaff, getMyLeaves);
router.get('/calendar', isStaff, leaveCalendar);
router.get('/ledger', isStaff, ledger);
router.post('/:id/cancel', isStaff, cancelMyLeave);
router.get('/:id/attachment', isStaff, downloadAttachment);

// ---- line managers and HR (checked in the service) ----
router.get('/queue', isStaff, leaveQueue);
router.post('/:id/decision', isStaff, validate(leaveDecisionSchema), decideLeaveHandler);
router.post('/:id/recall', isStaff, validate(recallSchema), recallLeaveHandler);

// ---- HR ----
router.get('/all', authorize('leave:approve'), getAllLeaves);
router.put(
  '/:id/status',
  authorize('leave:approve'),
  validate(leaveStatusSchema),
  updateLeaveStatus,
);
router.get('/policies/all', authorize('leave:approve'), listAllPolicies);
router.post('/policies', authorize('leave:manage'), validate(policySchema), createPolicy);
router.put(
  '/policies/:id',
  authorize('leave:manage'),
  validate(policySchema),
  updatePolicy,
);
router.get('/balances', authorize('leave:approve'), balancesOverview);
router.get('/balances/:staffId', authorize('leave:approve'), staffBalances);
router.post(
  '/balances/:staffId/adjust',
  authorize('leave:manage'),
  validate(adjustSchema),
  adjust,
);

export default router;
