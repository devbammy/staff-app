import express from 'express';
import isStaff from '../middleware/isStaff.js';
import validate from '../middleware/validate.js';
import * as c from '../controllers/commsController.js';
import { markReadSchema, preferencesSchema } from '../validation/commsSchemas.js';

/**
 * The notification centre [3.7]: my in-app notifications and my
 * preferences. Announcements live at /api/announcements.
 */
const router = express.Router();

router.get('/inbox', isStaff, c.inbox);
router.get('/inbox/unread-count', isStaff, c.unreadCount);
router.post('/inbox/read', isStaff, validate(markReadSchema), c.markInboxRead);
router.get('/preferences', isStaff, c.getPreferences);
router.put('/preferences', isStaff, validate(preferencesSchema), c.putPreferences);

export default router;
