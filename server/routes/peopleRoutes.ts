import express from 'express';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import { documentUpload, spreadsheetUpload } from '../config/multer.js';
import {
  approveChangeRequest,
  archiveDocument,
  cancelMyChangeRequest,
  createChangeRequest,
  createEvent,
  downloadDocument,
  exportPeopleHandler,
  getAlerts,
  getDirectory,
  getEvents,
  getMyEvents,
  getMyProfile,
  getProfile,
  importPeopleHandler,
  listChangeRequests,
  listDocuments,
  listMyChangeRequests,
  listMyDocuments,
  rejectChangeRequest,
  updateDocument,
  updateProfile,
  uploadDocument,
} from '../controllers/peopleController.js';
import {
  changeRequestSchema,
  documentUpdateSchema,
  documentUploadSchema,
  employmentEventSchema,
  importOptionsSchema,
  profileUpdateSchema,
  reviewNoteSchema,
} from '../validation/peopleSchemas.js';

/** Core HR [3.1]: profiles, employment history, documents, directory. */
const router = express.Router();

// ---- the signed-in person ----
router.get('/me/profile', isStaff, getMyProfile);
router.get('/me/events', isStaff, getMyEvents);
router.get('/me/documents', isStaff, listMyDocuments);
router.get('/me/change-requests', isStaff, listMyChangeRequests);
router.post(
  '/me/change-requests',
  isStaff,
  validate(changeRequestSchema),
  createChangeRequest,
);
router.post('/me/change-requests/:requestId/cancel', isStaff, cancelMyChangeRequest);

// Everyone: directory and org chart
router.get('/directory', isStaff, getDirectory);

// ---- HR ----
router.get('/alerts', authorize('staff:read'), getAlerts);
router.get('/export', authorize('staff:read'), exportPeopleHandler);
router.post(
  '/import',
  authorize('staff:manage'),
  spreadsheetUpload.single('file'),
  validate(importOptionsSchema),
  importPeopleHandler,
);

router.get('/change-requests', authorize('staff:manage'), listChangeRequests);
router.post(
  '/change-requests/:requestId/approve',
  authorize('staff:manage'),
  validate(reviewNoteSchema),
  approveChangeRequest,
);
router.post(
  '/change-requests/:requestId/reject',
  authorize('staff:manage'),
  validate(reviewNoteSchema),
  rejectChangeRequest,
);

// Download: HR, or the owner of a shared document (checked in the handler)
router.get('/documents/:docId/download', isStaff, downloadDocument);
router.patch(
  '/documents/:docId',
  authorize('documents:manage'),
  validate(documentUpdateSchema),
  updateDocument,
);
router.post('/documents/:docId/archive', authorize('documents:manage'), archiveDocument);

router.get('/:id/profile', authorize('staff:read'), getProfile);
router.put(
  '/:id/profile',
  authorize('staff:manage'),
  validate(profileUpdateSchema),
  updateProfile,
);
router.get('/:id/events', authorize('staff:read'), getEvents);
router.post(
  '/:id/events',
  authorize('staff:manage'),
  validate(employmentEventSchema),
  createEvent,
);
router.get('/:id/documents', authorize('documents:manage'), listDocuments);
router.post(
  '/:id/documents',
  authorize('documents:manage'),
  documentUpload.single('file'),
  validate(documentUploadSchema),
  uploadDocument,
);

export default router;
