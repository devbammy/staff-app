import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
import { docsForStaff } from '../services/docsService.js';

/** GET /api/docs: the sections this person can read [Phase 4]. */
export const listDocs: RequestHandler = async (req, res) => {
  try {
    res.json({ success: true, ...(await docsForStaff(req.staff!.id)) });
  } catch (error) {
    respondWithError(res, error, 'List docs');
  }
};
