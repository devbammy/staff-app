import express from 'express';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import * as c from '../controllers/commsController.js';
import {
  ticketCreateSchema,
  ticketMessageSchema,
  ticketUpdateSchema,
} from '../validation/commsSchemas.js';

/**
 * Help desk [3.7]. Requesters see only their own tickets (and never
 * internal notes) [SEC-05]; agents have `tickets:manage`.
 */
const router = express.Router();
const agent = authorize('tickets:manage');

router.post('/', isStaff, validate(ticketCreateSchema), c.createTicket);
router.get('/mine', isStaff, c.myTickets);
router.get('/agents', agent, c.ticketAgents);
router.get('/', agent, c.ticketQueue);
router.get('/:id', isStaff, c.getTicket);
router.post('/:id/messages', isStaff, validate(ticketMessageSchema), c.addTicketMessage);
router.post('/:id/close', isStaff, c.closeTicket);
router.patch('/:id', agent, validate(ticketUpdateSchema), c.updateTicket);

export default router;
