import { z } from 'zod';
import { nonEmpty } from '../middleware/validate.js';

export const sendNotificationSchema = z.object({
  title: nonEmpty(200),
  message: nonEmpty(5000),
});
