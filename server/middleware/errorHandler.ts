import { logger } from '../lib/logger.js';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';

/** JSON 404 for unknown API routes (Express' default is an HTML page). */
export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
};

/**
 * Last-resort error handler: always JSON, never leaks internals. [SEC-13]
 * Express 5 forwards rejected promises from async handlers here too.
 */
const uploadLimitFor = (url: string): string =>
  /\/api\/people\/import/.test(url)
    ? '1MB'
    : /\/api\/people\/[^/]+\/(documents|photo)|\/api\/leave\/apply/.test(url)
      ? '5MB'
      : '500KB';

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  // Upload problems (file too large, wrong type) are the client's fault
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `File is too large (max ${uploadLimitFor(req.originalUrl)})`
        : err.message;
    return res.status(400).json({ success: false, message });
  }
  if (
    err?.message === 'Unsupported file type' ||
    err?.message === 'Upload a .csv or .xlsx file' ||
    err?.message === 'Upload a JPG, PNG or WebP photo'
  ) {
    return res.status(400).json({ success: false, message: err.message });
  }

  // Malformed JSON body / payload over the size limit
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Invalid JSON body' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body too large' });
  }

  // Bad ObjectId in a query, e.g. /tasks/not-an-id
  if (err?.name === 'CastError') {
    return res.status(400).json({ success: false, message: `Invalid ${err.path}` });
  }

  logger.error({ err }, 'Unhandled error');
  return res.status(500).json({ success: false, message: 'Server error' });
};
