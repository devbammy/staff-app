import type { RequestHandler } from 'express';
import { AppError, respondWithError } from '../lib/errors.js';
import Staff from '../models/Staff.js';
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
    // Requiring two-step sign-in: the person turning it on must have it,
    // or they'd lock themselves out of this page [Phase 4]
    const security = req.body.security as { require2faForAdmins?: boolean } | undefined;
    if (security?.require2faForAdmins) {
      const me = await Staff.findById(req.staff!.id).select('twoFactorEnabled').lean();
      if (!me?.twoFactorEnabled) {
        throw new AppError('Turn on two-step sign-in for your own account first.');
      }
    }
    const settings = await updateSettings(req.body, req);
    res.status(200).json({ success: true, message: 'Settings saved', settings });
  } catch (error) {
    respondWithError(res, error, 'Update settings');
  }
};
