import { logger } from './logger.js';
import type { Response } from 'express';

/**
 * An error that is safe to show the client. Services throw these for rule
 * violations (400), missing records (404), forbidden actions (403), etc.
 */
export class AppError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AppError';
    this.status = status;
  }
}

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: number }).code === 11000;

/**
 * Send a JSON error for anything a controller catches:
 * AppError → its status and message; duplicate key → 400 with
 * `duplicateMessage`; anything else → logged 500 with a generic message.
 */
export const respondWithError = (
  res: Response,
  error: unknown,
  label: string,
  duplicateMessage = 'That record already exists',
): Response => {
  if (error instanceof AppError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (isDuplicateKey(error)) {
    return res.status(400).json({ success: false, message: duplicateMessage });
  }
  logger.error({ err: error, label }, `${label} failed`);
  return res.status(500).json({ success: false, message: 'Server error' });
};
