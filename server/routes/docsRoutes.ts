import express from 'express';
import isStaff from '../middleware/isStaff.js';
import { listDocs } from '../controllers/docsController.js';

/** In-app documentation, filtered to what the viewer can use [Phase 4]: /api/docs */
const router = express.Router();

router.get('/', isStaff, listDocs);

export default router;
