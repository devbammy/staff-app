import type { Request, RequestHandler, Response } from 'express';
import Ticket from '../models/Ticket.js';

// Staff may only act on tickets they created [SEC-05]
const isTicketOwner = (ticket: { createdBy?: unknown }, req: Request) =>
  Boolean(req.staff) && ticket.createdBy?.toString() === String(req.staff!.id);

const forbidden = (res: Response) =>
  res
    .status(403)
    .json({ success: false, message: 'Not authorized for this ticket' });

// Create new ticket
export const createTicket: RequestHandler = async (req, res) => {
  try {
    const { title, category, message } = req.body;
    const createdBy = req.staff!.id;

    if (!title || !message)
      return res
        .status(400)
        .json({ success: false, message: 'Title and message are required' });

    const ticket = new Ticket({
      title,
      category,
      createdBy,
      messages: [{ senderRole: 'staff', message }],
    });

    await ticket.save();
    res
      .status(201)
      .json({ success: true, message: 'Ticket created successfully', ticket });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error creating ticket',
      error: err.message,
    });
  }
};

// Get all tickets (admin)
export const getAllTickets: RequestHandler = async (req, res) => {
  try {
    const tickets = await Ticket.find()
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 });
    res.status(200).json({ success: true, tickets });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error fetching tickets',
      error: err.message,
    });
  }
};

// Get own tickets (staff)
export const getMyTickets: RequestHandler = async (req, res) => {
  try {
    const tickets = await Ticket.find({ createdBy: req.staff!.id }).sort({
      createdAt: -1,
    });
    res.status(200).json({ success: true, tickets });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error fetching tickets',
      error: err.message,
    });
  }
};

// Reply to a ticket
export const replyTicket: RequestHandler = async (req, res) => {
  try {
    const { ticketId } = req.params;
    const { message } = req.body;
    // Role comes from the authenticated principal, never the body [SEC-05]
    const senderRole = req.admin ? 'admin' : 'staff';

    if (!message)
      return res
        .status(400)
        .json({ success: false, message: 'Message content required' });

    const ticket = await Ticket.findById(ticketId);
    if (!ticket)
      return res
        .status(404)
        .json({ success: false, message: 'Ticket not found' });

    if (senderRole === 'staff' && !isTicketOwner(ticket, req)) {
      return forbidden(res);
    }

    ticket.messages.push({ senderRole, message });
    await ticket.save();

    res
      .status(200)
      .json({ success: true, message: 'Reply added successfully', ticket });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error replying to ticket',
      error: err.message,
    });
  }
};

// ✅ Mark as resolved
export const resolveTicket: RequestHandler = async (req, res) => {
  try {
    const { ticketId } = req.params;
    const ticket = await Ticket.findById(ticketId);

    if (!ticket)
      return res
        .status(404)
        .json({ success: false, message: 'Ticket not found' });

    if (!isTicketOwner(ticket, req)) return forbidden(res);

    if (ticket.status === 'closed')
      return res
        .status(400)
        .json({ success: false, message: 'Ticket already closed' });

    ticket.status = 'resolved';
    await ticket.save();

    res
      .status(200)
      .json({ success: true, message: 'Ticket marked as resolved', ticket });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error resolving ticket',
      error: err.message,
    });
  }
};

// Close ticket
export const closeTicket: RequestHandler = async (req, res) => {
  try {
    const { ticketId } = req.params;
    const ticket = await Ticket.findById(ticketId);

    if (!ticket)
      return res
        .status(404)
        .json({ success: false, message: 'Ticket not found' });

    if (!isTicketOwner(ticket, req)) return forbidden(res);

    ticket.status = 'closed';
    await ticket.save();

    res
      .status(200)
      .json({ success: true, message: 'Ticket closed successfully', ticket });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error closing ticket',
      error: err.message,
    });
  }
};
