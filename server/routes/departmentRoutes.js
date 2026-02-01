import express from 'express';
import {
  createDepartment,
  getDepartments,
  updateDepartmentMembers,
  updateTeamLead,
} from '../controllers/departmentController.js';
import isAdmin from '../middleware/isAdmin.js';

const router = express.Router();

router.post('/', isAdmin, createDepartment);
router.patch('/:id/make-team-lead', isAdmin, updateTeamLead);
router.patch('/:id/update', isAdmin, updateDepartmentMembers);
router.get('/get-all', isAdmin, getDepartments);

export default router;
