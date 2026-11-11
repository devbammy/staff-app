import express from 'express';
import {
  adminLogin,
  adminLogout,
  deleteStaff,
  getAllStaff,
  getDepartmentRecommendations,
  getStaffById,
  reactivateStaff,
  registerStaff,
  setAdminRole,
  updateStaff,
} from '../controllers/adminController.js';
import { authorize } from '../middleware/auth.js';
import { listAuditLogs } from '../controllers/auditController.js';
import validate from '../middleware/validate.js';
import {
  adminRoleSchema,
  createStaffSchema,
  updateStaffSchema,
} from '../validation/staffSchemas.js';

const router = express.Router();

router.post('/login', adminLogin);
router.post('/logout', adminLogout);
router.post(
  '/create-staff',
  authorize('staff:manage'),
  validate(createStaffSchema),
  registerStaff,
);
router.get('/get-all-staff', authorize('staff:read'), getAllStaff);
router.get('/get-staff/:id', authorize('staff:read'), getStaffById);
router.put(
  '/update-staff/:id',
  authorize('staff:manage'),
  validate(updateStaffSchema),
  updateStaff,
);
// Deactivates (soft delete) [BUG-16]
router.delete('/delete-staff/:id', authorize('staff:manage'), deleteStaff);
router.patch(
  '/staff/:id/admin-role',
  authorize('settings:manage'),
  validate(adminRoleSchema),
  setAdminRole,
);
router.patch('/reactivate-staff/:id', authorize('staff:manage'), reactivateStaff);

// Audit log (read-only; entries are append-only)
router.get('/audit-logs', authorize('audit:read'), listAuditLogs);

// recommendations
router.get('/recommendations', authorize('insights:read'), getDepartmentRecommendations);

export default router;
