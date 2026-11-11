// routes/leaveRoutes.js
import express from 'express';
import {
  applyLeave,
  getMyLeaves,
  getAllLeaves,
  updateLeaveStatus,
} from '../controllers/leaveController.js';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import { applyLeaveSchema, leaveStatusSchema } from '../validation/leaveSchemas.js';

const router = express.Router();

// Staff
router.post('/apply', isStaff, validate(applyLeaveSchema), applyLeave);
// Deprecated alias kept so older clients keep working during rollout.
// The :id param is ignored; the staff ID always comes from the session. [SEC-03]
router.post('/:id/apply', isStaff, validate(applyLeaveSchema), applyLeave);
router.get('/my-leaves', isStaff, getMyLeaves);

// Admin
router.get('/all', authorize('leave:approve'), getAllLeaves);
router.put(
  '/:id/status',
  authorize('leave:approve'),
  validate(leaveStatusSchema),
  updateLeaveStatus,
);

export default router;
