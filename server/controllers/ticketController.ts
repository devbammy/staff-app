import type { Request, RequestHandler, Response } from 'express';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import { respondWithError } from '../lib/errors.js';
import Ticket from '../models/Ticket.js';
import { recordAudit } from '../services/auditService.js';

// Staff may only act on tickets they created [SEC-05]
const isTicketOwner = (ticket: { createdBy?: unknown }, req: Request) =>
  Boolean(req.staff) && ticket.createdBy?.toString() === String(req.staff!.id);

const forbidden = (res: Response) =>
  res.status(403).json({ success: false, message: 'Not authorized for this ticket' });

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
    respondWithError(res, err, 'Error creating ticket');
  }
};

// Get all tickets (admin)
export const getAllTickets: RequestHandler = async (req, res) => {
  try {
    // Optional: ?status=open|resolved|closed, ?page=&limit=
    const filter: Record<string, unknown> = {};
    const { status } = req.query;
    if (typeof status === 'string' && ['open', 'resolved', 'closed'].includes(status)) {
      filter.status = status;
    }
    const pagination = optionalPagination(req.query as Record<string, unknown>);
    const { items: tickets, meta } = await withMeta(
      pagination,
      () =>
        applyPage(
          Ticket.find(filter)
            .populate('createdBy', 'name email role')
            .sort({ createdAt: -1 }),
          pagination,
        ),
      () => Ticket.countDocuments(filter),
    );
    res.status(200).json({ success: true, tickets, ...(meta && { meta }) });
  } catch (err) {
    respondWithError(res, err, 'Error fetching tickets');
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
    respondWithError(res, err, 'Error fetching tickets');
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
      return res.status(404).json({ success: false, message: 'Ticket not found' });

    if (senderRole === 'staff' && !isTicketOwner(ticket, req)) {
      return forbidden(res);
    }

    ticket.messages.push({ senderRole, message });
    await ticket.save();

    res.status(200).json({ success: true, message: 'Reply added successfully', ticket });
  } catch (err) {
    respondWithError(res, err, 'Error replying to ticket');
  }
};

// ✅ Mark as resolved
export const resolveTicket: RequestHandler = async (req, res) => {
  try {
    const { ticketId } = req.params;
    const ticket = await Ticket.findById(ticketId);

    if (!ticket)
      return res.status(404).json({ success: false, message: 'Ticket not found' });

    if (!isTicketOwner(ticket, req)) return forbidden(res);

    if (ticket.status === 'closed')
      return res.status(400).json({ success: false, message: 'Ticket already closed' });

    ticket.status = 'resolved';
    await ticket.save();

    res.status(200).json({ success: true, message: 'Ticket marked as resolved', ticket });
  } catch (err) {
    respondWithError(res, err, 'Error resolving ticket');
  }
};

// Close ticket
export const closeTicket: RequestHandler = async (req, res) => {
  try {
    const { ticketId } = req.params;
    const ticket = await Ticket.findById(ticketId);

    if (!ticket)
      return res.status(404).json({ success: false, message: 'Ticket not found' });

    if (!isTicketOwner(ticket, req)) return forbidden(res);

    ticket.status = 'closed';
    await ticket.save();

    res
      .status(200)
      .json({ success: true, message: 'Ticket closed successfully', ticket });
  } catch (err) {
    respondWithError(res, err, 'Error closing ticket');
  }
};

// Admin: mark a ticket resolved or closed (tickets:manage)
export const adminSetTicketStatus: RequestHandler = async (req, res) => {
  try {
    const { status } = req.body as { status: 'open' | 'resolved' | 'closed' };
    const ticket = await Ticket.findById(String(req.params.ticketId));
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }
    const before = ticket.status;
    ticket.status = status;
    await ticket.save();
    await recordAudit(req, {
      action: 'ticket.status',
      entity: { type: 'Ticket', id: ticket._id, label: ticket.title },
      before: { status: before },
      after: { status },
    });
    res.status(200).json({ success: true, message: `Ticket ${status}`, ticket });
  } catch (err) {
    respondWithError(res, err, 'Set ticket status');
  }
};
