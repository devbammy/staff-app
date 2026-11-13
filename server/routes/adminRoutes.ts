import express from 'express';
import {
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
import { twoFactorAdminReset } from '../controllers/authController.js';
import { twoFactorResetSchema } from '../validation/authSchemas.js';
import { listAuditLogs } from '../controllers/auditController.js';
import {
  getSettingsHandler,
  updateSettingsHandler,
} from '../controllers/settingsController.js';
import { settingsUpdateSchema } from '../validation/settingsSchemas.js';
import validate from '../middleware/validate.js';
import {
  adminRoleSchema,
  createStaffSchema,
  updateStaffSchema,
} from '../validation/staffSchemas.js';

const router = express.Router();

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
  authorize('roles:manage'),
  validate(adminRoleSchema),
  setAdminRole,
);
router.patch('/reactivate-staff/:id', authorize('staff:manage'), reactivateStaff);
// Lost phone: turn someone's two-step sign-in off so they can set it up again
router.post(
  '/staff/:id/2fa/reset',
  authorize('roles:manage'),
  validate(twoFactorResetSchema),
  twoFactorAdminReset,
);

// HR-editable settings: attendance windows, penalties, offices, leave rules
router.get('/settings', authorize('settings:manage'), getSettingsHandler);
router.put(
  '/settings',
  authorize('settings:manage'),
  validate(settingsUpdateSchema),
  updateSettingsHandler,
);

// Audit log (read-only; entries are append-only)
router.get('/audit-logs', authorize('audit:read'), listAuditLogs);

// recommendations
router.get('/recommendations', authorize('insights:read'), getDepartmentRecommendations);

export default router;
