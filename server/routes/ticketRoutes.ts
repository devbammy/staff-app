import express from 'express';
import {
  createTicket,
  getAllTickets,
  getMyTickets,
  replyTicket,
  closeTicket,
  resolveTicket,
  adminSetTicketStatus,
} from '../controllers/ticketController.js';
import isStaff from '../middleware/isStaff.js';
import { authorize } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  createTicketSchema,
  replyTicketSchema,
  ticketStatusSchema,
} from '../validation/miscSchemas.js';

const router = express.Router();

// client/staff routes
router.post('/create', isStaff, validate(createTicketSchema), createTicket);
router.get('/my-tickets', isStaff, getMyTickets);
router.put('/reply/:ticketId', isStaff, validate(replyTicketSchema), replyTicket);
router.put('/resolve/:ticketId', isStaff, resolveTicket);
router.put('/close/:ticketId', isStaff, closeTicket);

// admin routes
router.get('/all', authorize('tickets:manage'), getAllTickets);
// Separate path: the old duplicate PUT /reply/:ticketId was shadowed by the
// isStaff route above, so admins could never reply [BUG-06]
router.put(
  '/admin/reply/:ticketId',
  authorize('tickets:manage'),
  validate(replyTicketSchema),
  replyTicket,
);
router.put(
  '/admin/status/:ticketId',
  authorize('tickets:manage'),
  validate(ticketStatusSchema),
  adminSetTicketStatus,
);

export default router;
