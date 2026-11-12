import express from 'express';
import { kioskCode } from '../controllers/timeController.js';

/**
 * Reception kiosk device API [3.2]. Not a user session: the device sends
 * the token it was given when HR created it, in X-Kiosk-Token.
 */
const router = express.Router();

router.get('/code', kioskCode);

export default router;
