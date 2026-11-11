import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
import {
  DEFAULT_SETTINGS,
  getSettings,
  updateSettings,
} from '../services/settingsService.js';

/** GET /api/admin/settings (settings:manage) */
export const getSettingsHandler: RequestHandler = async (_req, res) => {
  try {
    res.status(200).json({
      success: true,
      settings: await getSettings(),
      defaults: DEFAULT_SETTINGS,
    });
  } catch (error) {
    respondWithError(res, error, 'Get settings');
  }
};

/**
 * PUT /api/admin/settings (settings:manage)
 * Body: any of { attendance, offices, leave }; each section sent replaces the
 * stored one. Validated as a whole (e.g. late time must be after opening).
 */
export const updateSettingsHandler: RequestHandler = async (req, res) => {
  try {
    const settings = await updateSettings(req.body, req);
    res.status(200).json({ success: true, message: 'Settings saved', settings });
  } catch (error) {
    respondWithError(res, error, 'Update settings');
  }
};
