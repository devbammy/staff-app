import express from 'express';
import {
  createDepartment,
  getDepartments,
  updateDepartmentMembers,
  updateTeamLead,
} from '../controllers/departmentController.js';
import isAdmin from '../middleware/isAdmin.js';
import validate from '../middleware/validate.js';
import {
  createDepartmentSchema,
  membersSchema,
  teamLeadSchema,
} from '../validation/staffSchemas.js';

const router = express.Router();

router.post('/', isAdmin, validate(createDepartmentSchema), createDepartment);
router.patch(
  '/:id/make-team-lead',
  isAdmin,
  validate(teamLeadSchema),
  updateTeamLead,
);
router.patch(
  '/:id/update',
  isAdmin,
  validate(membersSchema),
  updateDepartmentMembers,
);
router.get('/get-all', isAdmin, getDepartments);

export default router;
