import express from 'express';
import {
  createTicket,
  getAllTickets,
  getMyTickets,
  replyTicket,
  closeTicket,
  resolveTicket,
} from '../controllers/ticketController.js';
import isStaff from '../middleware/isStaff.js';
import isAdmin from '../middleware/isAdmin.js';

const router = express.Router();

// client/staff routes
router.post('/create', isStaff, createTicket);
router.get('/my-tickets', isStaff, getMyTickets);
router.put('/reply/:ticketId', isStaff, replyTicket);
router.put('/resolve/:ticketId', isStaff, resolveTicket);
router.put('/close/:ticketId', isStaff, closeTicket);

// admin routes
router.get('/all', isAdmin, getAllTickets);
router.put('/reply/:ticketId', isAdmin, replyTicket);

export default router;
