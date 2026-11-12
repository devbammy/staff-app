import express from 'express';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import * as c from '../controllers/appraisalController.js';
import {
  acknowledgeSchema,
  advanceSchema,
  calibrateSchema,
  checkInSchema,
  closePipSchema,
  cycleSchema,
  goalSchema,
  goalUpdateSchema,
  managerReviewSchema,
  peerFeedbackSchema,
  peersSchema,
  pipSchema,
  selfReviewSchema,
  templateSchema,
} from '../validation/performanceSchemas.js';

/** Performance management [3.5]. */
const router = express.Router();
const hr = authorize('reviews:manage');

// Templates and cycles: HR
router.get('/templates', hr, c.getTemplates);
router.post('/templates', hr, validate(templateSchema), c.createTemplate);
router.put('/templates/:id', hr, validate(templateSchema), c.updateTemplate);
router.post('/templates/:id/archive', hr, c.archiveTemplate);
router.get('/cycles', hr, c.listCycles);
router.post('/cycles', hr, validate(cycleSchema), c.createCycle);
router.get('/cycles/:id', hr, c.getCycle);
router.put('/cycles/:id', hr, validate(cycleSchema), c.updateCycle);
router.delete('/cycles/:id', hr, c.deleteDraftCycle);
router.post('/cycles/:id/launch', hr, c.launch);
router.post('/cycles/:id/advance', hr, validate(advanceSchema), c.advance);

// Everyone; who may do what is checked in the service
router.get('/mine', isStaff, c.myPerformance);
router.get('/team', isStaff, c.teamPerformance);
router.get('/appraisals/:id', isStaff, c.getAppraisal);
router.put('/appraisals/:id/self', isStaff, validate(selfReviewSchema), c.putSelf);
router.put(
  '/appraisals/:id/manager',
  isStaff,
  validate(managerReviewSchema),
  c.putManager,
);
router.post('/appraisals/:id/calibrate', hr, validate(calibrateSchema), c.postCalibrate);
router.post('/appraisals/:id/peers', isStaff, validate(peersSchema), c.postPeers);
router.post(
  '/appraisals/:id/peer-feedback',
  isStaff,
  validate(peerFeedbackSchema),
  c.postPeerFeedback,
);
router.post(
  '/appraisals/:id/acknowledge',
  isStaff,
  validate(acknowledgeSchema),
  c.postAcknowledge,
);

router.get('/goals', isStaff, c.listGoals);
router.post('/goals', isStaff, validate(goalSchema), c.createGoal);
router.put('/goals/:id', isStaff, validate(goalUpdateSchema), c.updateGoal);

router.get('/pips', isStaff, c.listPips);
router.post('/pips', isStaff, validate(pipSchema), c.postPip);
router.get('/pips/:id', isStaff, c.getPip);
router.post('/pips/:id/check-in', isStaff, validate(checkInSchema), c.postCheckIn);
router.post('/pips/:id/close', isStaff, validate(closePipSchema), c.postClosePip);

export default router;
