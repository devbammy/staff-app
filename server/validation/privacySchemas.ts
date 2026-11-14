import { z } from 'zod';
import { DATA_REQUEST_TYPES } from '../models/DataRequest.js';

/** Personal data requests and anonymising [Phase 4] */
export const dataRequestSchema = z.object({
  type: z.enum(DATA_REQUEST_TYPES),
  details: z.string().trim().max(2000).optional(),
});

export const dataRequestDecisionSchema = z.object({
  status: z.enum(['done', 'refused']),
  response: z.string().trim().min(1, 'Tell them what you did, or why not').max(2000),
});

// Typed confirmation: anonymising cannot be undone
export const anonymiseSchema = z.object({
  confirm: z.literal(true),
});
