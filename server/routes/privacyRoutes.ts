import express from 'express';
import { authorize } from '../middleware/auth.js';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import * as c from '../controllers/privacyController.js';
import {
  anonymiseSchema,
  dataRequestDecisionSchema,
  dataRequestSchema,
} from '../validation/privacySchemas.js';

/** Personal data rights and retention (NDPA) [Phase 4]: /api/privacy */
const router = express.Router();
const pm = authorize('privacy:manage');

// Anyone signed in: their own data
router.get('/me/export', isStaff, c.exportMine);
router.get('/me/requests', isStaff, c.myRequests);
router.post('/me/requests', isStaff, validate(dataRequestSchema), c.createRequest);

// HR
router.get('/requests', pm, c.listRequests);
router.post(
  '/requests/:id/decide',
  pm,
  validate(dataRequestDecisionSchema),
  c.decideRequest,
);
router.get(
  '/people/:id/export',
  authorize('privacy:manage', 'staff:sensitive'),
  c.exportPerson,
);
router.get('/retention', pm, c.retention);
// Cannot be undone: super admin (roles:manage) as well
router.post(
  '/people/:id/anonymise',
  authorize('privacy:manage', 'roles:manage'),
  validate(anonymiseSchema),
  c.anonymise,
);

export default router;
