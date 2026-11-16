import type { Request, RequestHandler, Response } from 'express';
import mongoose from 'mongoose';
import Staff from '../models/Staff.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { hasPermission } from '../lib/permissions.js';
import { createTicket } from '../services/ticketService.js';
import {
  photoBytes,
  removePhoto,
  setPhoto,
  type PhotoSize,
} from '../services/photoService.js';
import {
  cardPdfFor,
  cardsToPrint,
  cardView,
  markPrinted,
  reissueCard,
  sheetPdfFor,
  verifyCard,
} from '../services/idCardService.js';
import { sheetQuerySchema } from '../validation/idCardSchemas.js';

/** Profile photos and staff ID cards [ID cards]. */
const handle =
  (
    label: string,
    fn: (req: Request, res: Response) => Promise<unknown>,
  ): RequestHandler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      respondWithError(res, error, label);
    }
  };

const idParam = (req: Request) => {
  const id = String(req.params.id);
  if (!mongoose.isValidObjectId(id)) throw new AppError('Not found', 404);
  return id;
};

const sendPdf = (res: Response, filename: string, pdf: Buffer) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
};

const fileName = (name: string, staffNumber?: string | null) =>
  `ID card ${staffNumber ?? ''} ${name}`
    .replace(/[^\w .-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim() + '.pdf';

const SIZES = new Set<PhotoSize>(['s', 'm', 'l']);

/**
 * Send a photo. Images load from the client's origin, so the response is
 * allowed cross-origin (helmet defaults to same-origin). A link with the
 * current ?v= is cached for a year; a new photo changes the link.
 */
const sendPhoto = async (
  req: Request,
  res: Response,
  photo: { publicId: string; version: number },
  privateCache: string,
) => {
  const size = SIZES.has(req.query.size as PhotoSize)
    ? (req.query.size as PhotoSize)
    : 'm';
  const bytes = await photoBytes(photo, size);
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader(
    'Cache-Control',
    Number(req.query.v) === photo.version ? privateCache : 'private, no-cache',
  );
  res.send(bytes);
};

// ---------- photos ----------

export const getPhoto = handle('Get photo', async (req, res) => {
  const staff = await Staff.findById(idParam(req)).select('photo status anonymisedAt');
  // Former colleagues' photos are for HR only
  const visible =
    staff?.photo &&
    !staff.anonymisedAt &&
    (staff.status !== 'terminated' || hasPermission(req.staff!.adminRole, 'staff:read'));
  if (!visible) throw new AppError('No photo', 404);
  await sendPhoto(req, res, staff.photo!, 'private, max-age=31536000, immutable');
});

export const uploadMyPhoto = handle('Upload my photo', async (req, res) => {
  res.json({ success: true, ...(await setPhoto(req, req.staff!.id, req.file)) });
});

export const removeMyPhoto = handle('Remove my photo', async (req, res) => {
  res.json({ success: true, ...(await removePhoto(req, req.staff!.id)) });
});

export const uploadPhoto = handle('Upload photo', async (req, res) => {
  res.json({ success: true, ...(await setPhoto(req, idParam(req), req.file)) });
});

export const removePhotoFor = handle('Remove photo', async (req, res) => {
  res.json({ success: true, ...(await removePhoto(req, idParam(req))) });
});

// ---------- ID cards ----------

export const myIdCard = handle('My ID card', async (req, res) => {
  res.json({ success: true, ...(await cardView(req.staff!.id)) });
});

export const myIdCardPdf = handle('My ID card PDF', async (req, res) => {
  const { pdf, name, staffNumber } = await cardPdfFor(req.staff!.id);
  sendPdf(res, fileName(name, staffNumber), pdf);
});

const REASON_LABEL: Record<string, string> = {
  lost: 'lost',
  damaged: 'damaged',
  stolen: 'stolen',
  other: 'needs replacing',
};

/** Staff: ask HR for a new card. Raised as a help desk ticket. */
export const requestReplacement = handle('Request ID card', async (req, res) => {
  const { reason, details } = req.body as { reason: string; details?: string | null };
  const ticket = await createTicket(req, {
    title: `New ID card: my card is ${REASON_LABEL[reason]}`,
    category: 'hr',
    priority: reason === 'stolen' ? 'high' : 'normal',
    message:
      `Please issue me a new staff ID card. My card is ${REASON_LABEL[reason]}.` +
      (details ? `\n\n${details}` : ''),
  });
  res.status(201).json({ success: true, ticket: { _id: String(ticket._id) } });
});

export const idCard = handle('ID card', async (req, res) => {
  res.json({ success: true, ...(await cardView(idParam(req), { history: true })) });
});

export const idCardPdf = handle('ID card PDF', async (req, res) => {
  const { pdf, name, staffNumber } = await cardPdfFor(idParam(req));
  sendPdf(res, fileName(name, staffNumber), pdf);
});

export const reissue = handle('Reissue ID card', async (req, res) => {
  const id = idParam(req);
  await reissueCard(req, id, (req.body as { reason?: string | null }).reason);
  res.json({ success: true, ...(await cardView(id, { history: true })) });
});

export const printed = handle('Mark ID card printed', async (req, res) => {
  const id = idParam(req);
  await markPrinted(req, id);
  res.json({ success: true, ...(await cardView(id, { history: true })) });
});

export const toPrint = handle('ID cards to print', async (_req, res) => {
  res.json({ success: true, cards: await cardsToPrint() });
});

export const sheet = handle('ID card sheet', async (req, res) => {
  const parsed = sheetQuerySchema.safeParse(req.query);
  if (!parsed.success) throw new AppError('Choose between 1 and 45 people');
  sendPdf(res, 'ID cards.pdf', await sheetPdfFor(parsed.data.ids));
});

// ---------- public verify page ----------

export const verify = handle('Verify ID card', async (req, res) => {
  const result = await verifyCard(String(req.params.token));
  if (!result) throw new AppError('This card wasn’t found', 404);
  res.setHeader('Cache-Control', 'no-store');
  if (!result.valid) return res.json({ success: true, card: result });
  const { photo, ...card } = result;
  res.json({ success: true, card: { ...card, photoVersion: photo?.version ?? null } });
});

export const verifyPhoto = handle('Verify ID card photo', async (req, res) => {
  const result = await verifyCard(String(req.params.token));
  if (!result?.valid || !result.photo) throw new AppError('No photo', 404);
  await sendPhoto(req, res, result.photo, 'private, max-age=300');
});
