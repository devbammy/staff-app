import express from 'express';
import rateLimit from 'express-rate-limit';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import { documentUpload } from '../config/multer.js';
import * as c from '../controllers/commsController.js';
import {
  announcementSchema,
  feedbackHrReplySchema,
  feedbackLookupSchema,
  feedbackSchema,
  feedbackSenderReplySchema,
  policySchema,
  surveyAnswerSchema,
  surveySchema,
} from '../validation/commsSchemas.js';

/** Announcements, policies, surveys, feedback and celebrations [3.7]. */

// ---------- /api/announcements ----------
export const announcementRoutes = express.Router();
// HR (announcements:manage) or a team lead for their department; checked in the service
announcementRoutes.get('/mine', isStaff, c.myAnnouncements);
announcementRoutes.get('/manage', isStaff, c.manageAnnouncements);
announcementRoutes.get(
  '/analytics/departments',
  authorize('announcements:manage'),
  c.departmentReadRates,
);
announcementRoutes.post('/', isStaff, validate(announcementSchema), c.postAnnouncement);
announcementRoutes.get('/:id', isStaff, c.getAnnouncement);
announcementRoutes.post('/:id/read', isStaff, c.readAnnouncement);
announcementRoutes.post('/:id/acknowledge', isStaff, c.acknowledgeAnnouncement);
announcementRoutes.post('/:id/withdraw', isStaff, c.withdrawAnnouncement);
announcementRoutes.post('/:id/remind', isStaff, c.remindAnnouncement);

// ---------- /api/policies ----------
export const policyRoutes = express.Router();
const hr = authorize('engagement:manage');
policyRoutes.get('/', isStaff, c.myPolicies);
policyRoutes.get('/report', hr, c.policyReport);
policyRoutes.post(
  '/',
  hr,
  documentUpload.single('file'),
  validate(policySchema),
  c.createPolicy,
);
policyRoutes.get('/:id/file', isStaff, c.policyFile);
policyRoutes.post('/:id/acknowledge', isStaff, c.acknowledgePolicy);
policyRoutes.post(
  '/:id/versions',
  hr,
  documentUpload.single('file'),
  validate(policySchema),
  c.newPolicyVersion,
);
policyRoutes.post('/:id/remind', hr, c.remindPolicy);
policyRoutes.post('/:id/archive', hr, c.archivePolicy);

// ---------- /api/engagement ----------
export const engagementRoutes = express.Router();

// Surveys: everyone answers; HR runs them
engagementRoutes.get('/surveys/mine', isStaff, c.mySurveys);
engagementRoutes.get('/surveys/:id/form', isStaff, c.getSurveyForMe);
// Not logged by the request logger (see app.ts) [3.7]
engagementRoutes.post(
  '/surveys/:id/respond',
  isStaff,
  validate(surveyAnswerSchema),
  c.respondSurvey,
);
engagementRoutes.get('/surveys', hr, c.listSurveys);
engagementRoutes.post('/surveys', hr, validate(surveySchema), c.createSurvey);
engagementRoutes.get('/surveys/:id', hr, c.getSurveyAdmin);
engagementRoutes.put('/surveys/:id', hr, validate(surveySchema), c.updateSurvey);
engagementRoutes.post('/surveys/:id/open', hr, c.openSurvey);
engagementRoutes.post('/surveys/:id/close', hr, c.closeSurvey);
engagementRoutes.get('/surveys/:id/results', hr, c.surveyResults);

// Anonymous feedback: signed in (to stop spam) but nothing about the sender is stored
const feedbackLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many messages. Try again in an hour.' },
});
engagementRoutes.post(
  '/feedback',
  isStaff,
  feedbackLimiter,
  validate(feedbackSchema),
  c.sendFeedback,
);
engagementRoutes.post(
  '/feedback/lookup',
  isStaff,
  feedbackLimiter,
  validate(feedbackLookupSchema),
  c.lookupFeedback,
);
engagementRoutes.post(
  '/feedback/reply',
  isStaff,
  feedbackLimiter,
  validate(feedbackSenderReplySchema),
  c.senderReply,
);
engagementRoutes.get('/feedback', hr, c.listFeedback);
engagementRoutes.post(
  '/feedback/:id/reply',
  hr,
  validate(feedbackHrReplySchema),
  c.replyFeedback,
);

// Birthdays and anniversaries
engagementRoutes.get('/celebrations', isStaff, c.celebrations);
