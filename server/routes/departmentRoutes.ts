import express from 'express';
import {
  createDepartment,
  getDepartments,
  updateDepartmentMembers,
  updateTeamLead,
} from '../controllers/departmentController.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  createDepartmentSchema,
  membersSchema,
  teamLeadSchema,
} from '../validation/staffSchemas.js';

const router = express.Router();

router.post(
  '/',
  authorize('departments:manage'),
  validate(createDepartmentSchema),
  createDepartment,
);
router.patch(
  '/:id/make-team-lead',
  authorize('departments:manage'),
  validate(teamLeadSchema),
  updateTeamLead,
);
router.patch(
  '/:id/update',
  authorize('departments:manage'),
  validate(membersSchema),
  updateDepartmentMembers,
);
router.get('/get-all', authorize('staff:read'), getDepartments);

export default router;
