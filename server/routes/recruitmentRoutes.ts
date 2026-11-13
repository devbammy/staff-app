import express from 'express';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import { documentUpload } from '../config/multer.js';
import * as c from '../controllers/recruitmentController.js';
import {
  cancelChecklistSchema,
  candidateSchema,
  checklistTemplateSchema,
  createRequisitionSchema,
  decideRequisitionSchema,
  exitInterviewSchema,
  hireSchema,
  interviewSchema,
  noteSchema,
  offerResponseSchema,
  offerSchema,
  publishSchema,
  requisitionSchema,
  requisitionStatusSchema,
  scorecardSchema,
  stageSchema,
  startChecklistSchema,
  tickSchema,
} from '../validation/recruitmentSchemas.js';

/**
 * Recruitment, onboarding and offboarding [3.6]. Routes open to every
 * signed-in person check the finer rules (hiring manager, interviewer,
 * checklist owner) in the service.
 */
const router = express.Router();
const hr = authorize('recruitment:manage');

// Requisitions
router.get('/requisitions', isStaff, c.listRequisitions);
router.post(
  '/requisitions',
  isStaff,
  validate(createRequisitionSchema),
  c.createRequisition,
);
router.get('/requisitions/:id', isStaff, c.getRequisition);
router.put(
  '/requisitions/:id',
  isStaff,
  validate(requisitionSchema),
  c.updateRequisition,
);
router.post('/requisitions/:id/submit', isStaff, c.submitRequisition);
router.post(
  '/requisitions/:id/decision',
  authorize('recruitment:approve'),
  validate(decideRequisitionSchema),
  c.decideRequisition,
);
router.post(
  '/requisitions/:id/publish',
  hr,
  validate(publishSchema),
  c.publishRequisition,
);
router.post(
  '/requisitions/:id/status',
  hr,
  validate(requisitionStatusSchema),
  c.requisitionStatus,
);
// HR and the hiring manager add candidates; anyone else's is a referral
router.post(
  '/requisitions/:id/candidates',
  isStaff,
  documentUpload.single('cv'),
  validate(candidateSchema),
  c.addCandidate,
);
router.get('/jobs', isStaff, c.openJobs);

// Applications
router.get('/applications/:id', isStaff, c.getApplication);
router.get('/applications/:id/cv', isStaff, c.getCv);
router.post('/applications/:id/stage', isStaff, validate(stageSchema), c.moveStage);
router.post('/applications/:id/notes', isStaff, validate(noteSchema), c.addNote);
router.post(
  '/applications/:id/interviews',
  isStaff,
  validate(interviewSchema),
  c.scheduleInterview,
);
router.post('/applications/:id/offers', hr, validate(offerSchema), c.createOffer);

// Interviews
router.get('/interviews/mine', isStaff, c.myInterviews);
router.post(
  '/interviews/:id/scorecard',
  isStaff,
  validate(scorecardSchema),
  c.submitScorecard,
);
router.post('/interviews/:id/cancel', isStaff, c.cancelInterview);

// Offers and hiring
router.put('/offers/:id', hr, validate(offerSchema), c.updateOffer);
router.get('/offers/:id/letter', hr, c.offerLetter);
router.post('/offers/:id/send', hr, c.sendOffer);
router.post('/offers/:id/respond', hr, validate(offerResponseSchema), c.respondOffer);
router.post('/offers/:id/hire', hr, validate(hireSchema), c.hire);
router.post('/staff/:id/invite', hr, c.resendInvite);

// Onboarding and offboarding
router.get('/checklists', isStaff, c.listChecklists);
router.get('/checklists/mine', isStaff, c.myChecklists);
router.post('/checklists', hr, validate(startChecklistSchema), c.startChecklist);
router.get('/checklists/:id', isStaff, c.getChecklist);
router.patch('/checklists/:id/items/:itemId', isStaff, validate(tickSchema), c.tick);
router.post(
  '/checklists/:id/exit-interview',
  hr,
  validate(exitInterviewSchema),
  c.exitInterview,
);
router.post('/checklists/:id/cancel', hr, validate(cancelChecklistSchema), c.cancel);
router.get('/checklist-templates', hr, c.getChecklistTemplates);
router.put(
  '/checklist-templates/:id',
  hr,
  validate(checklistTemplateSchema),
  c.updateChecklistTemplate,
);

export default router;
