import express from 'express';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import {
  decideTimesheet,
  listTimesheets,
  myTimesheet,
  saveMyTimesheet,
} from '../controllers/timeController.js';
import { decisionSchema, timesheetSchema } from '../validation/attendanceSchemas.js';

/** Weekly timesheets for contract and part-time staff [3.2]. */
const router = express.Router();

router.get('/mine', isStaff, myTimesheet);
router.put('/mine', isStaff, validate(timesheetSchema), saveMyTimesheet);
// Team leads (their reports) and HR (everyone); checked in the handlers
router.get('/', isStaff, listTimesheets);
router.post('/:id/decision', isStaff, validate(decisionSchema), decideTimesheet);

export default router;
