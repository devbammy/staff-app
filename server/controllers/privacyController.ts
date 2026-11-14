import type { Request, RequestHandler, Response } from 'express';
import mongoose from 'mongoose';
import { AppError, respondWithError } from '../lib/errors.js';
import { recordAudit } from '../services/auditService.js';
import * as privacy from '../services/privacyService.js';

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

const idParam = (req: Request, key = 'id') => {
  const id = String(req.params[key]);
  if (!mongoose.isValidObjectId(id)) throw new AppError('Not found', 404);
  return id;
};

const sendJsonFile = (res: Response, name: string, data: unknown) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(JSON.stringify(data, null, 2));
};

const today = () => new Date().toISOString().slice(0, 10);

/** GET /api/privacy/me/export: everything held about me. */
export const exportMine = handle('Export my data', async (req, res) => {
  const data = await privacy.exportPersonData(req.staff!.id, { forSelf: true });
  await recordAudit(req, {
    action: 'privacy.export',
    entity: { type: 'Staff', id: req.staff!.id, label: 'self' },
  });
  sendJsonFile(res, `my-startech-data-${today()}.json`, data);
});

/** GET /api/privacy/people/:id/export (privacy:manage + staff:sensitive) */
export const exportPerson = handle('Export person data', async (req, res) => {
  const id = idParam(req);
  const data = await privacy.exportPersonData(id, { forSelf: false });
  await recordAudit(req, {
    action: 'privacy.export',
    entity: { type: 'Staff', id, label: 'by HR' },
  });
  sendJsonFile(res, `staff-data-${id.slice(-6)}-${today()}.json`, data);
});

export const myRequests = handle('My data requests', async (req, res) => {
  res.json({ success: true, requests: await privacy.myRequests(req.staff!.id) });
});

export const createRequest = handle('Data request', async (req, res) => {
  const request = await privacy.createRequest(req, req.body);
  res.status(201).json({ success: true, request });
});

export const listRequests = handle('Data requests', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json({ success: true, requests: await privacy.listRequests(status) });
});

export const decideRequest = handle('Decide data request', async (req, res) => {
  const request = await privacy.decideRequest(req, idParam(req), req.body);
  res.json({ success: true, request });
});

export const retention = handle('Retention', async (_req, res) => {
  res.json({ success: true, due: await privacy.dueForAnonymising() });
});

export const anonymise = handle('Anonymise', async (req, res) => {
  const result = await privacy.anonymiseFormerEmployee(req, idParam(req));
  res.json({ success: true, ...result });
});
