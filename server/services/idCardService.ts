import crypto from 'node:crypto';
import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import IdCard from '../models/IdCard.js';
import Staff from '../models/Staff.js';
import Department from '../models/Department.js';
import { AppError } from '../lib/errors.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { assignAsset, createAsset } from './assetService.js';
import { getSettings } from './settingsService.js';
import { photoBytes } from './photoService.js';
import { cardPdf, sheetPdf, type CardData } from './idCardPdf.js';
import type { Id } from '../types/common.js';

/**
 * Staff ID cards [ID cards].
 *
 * - A card is issued automatically when someone is added (recordHire), and
 *   again when they rejoin. Leaving turns it off.
 * - The PDF is drawn from current details. When the name, job title,
 *   department or photo changes, the card is "out of date" until HR
 *   reissues it; reissuing replaces the old card and its QR code.
 * - The QR code links to a public verify page that shows only the photo,
 *   name, job title and whether the card is valid.
 */
export const COMPANY = 'StarTech One Nigeria Limited';

const appUrl = () => (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
export const verifyUrl = (token: string) => `${appUrl()}/verify/${token}`;
const newToken = () => crypto.randomBytes(18).toString('base64url');

const actor = (req: Request | null) =>
  req?.staff ? { id: req.staff.id, name: req.staff.name } : { name: 'System' };

/** What goes on the card, from the person's current record. */
const currentDetails = async (staffId: Id, session: ClientSession | null = null) => {
  const staff = await Staff.findById(staffId)
    .select('name jobTitle department staffNumber photo status anonymisedAt role')
    .session(session);
  if (!staff) throw new AppError('Staff not found', 404);
  const department = staff.department
    ? ((await Department.findById(staff.department).select('name').session(session))
        ?.name ?? null)
    : null;
  return {
    staff,
    details: {
      name: staff.name,
      jobTitle: staff.jobTitle ?? null,
      department,
      staffNumber: staff.staffNumber ?? null,
      photoVersion: staff.photo?.version ?? null,
    },
  };
};

type Details = Awaited<ReturnType<typeof currentDetails>>['details'];

const FIELD_LABEL: Record<keyof Details, string> = {
  name: 'name',
  jobTitle: 'job title',
  department: 'department',
  staffNumber: 'staff number',
  photoVersion: 'photo',
};

/** Which printed details no longer match the person (empty = up to date). */
const changedSince = (
  card: { details?: Partial<Record<keyof Details, unknown>> | null },
  now: Details,
) =>
  (Object.keys(FIELD_LABEL) as Array<keyof Details>)
    .filter((k) => (card.details?.[k] ?? null) !== (now[k] ?? null))
    .map((k) => FIELD_LABEL[k]);

/**
 * Issue a new card, replacing the current one. Pass the caller's session
 * when it runs inside another transaction (a hire).
 */
export const issueCard = async (
  req: Request | null,
  staffId: Id,
  {
    session = null,
    reason = 'Issued',
  }: { session?: ClientSession | null; reason?: string } = {},
) => {
  const { staff, details } = await currentDetails(staffId, session);
  if (staff.role === 'admin') throw new AppError('The system account has no ID card');
  if (staff.status === 'terminated' || staff.anonymisedAt)
    throw new AppError('Only current staff can have an ID card');

  const now = new Date();
  await IdCard.updateMany(
    { staff: staff._id, status: 'active' },
    { $set: { status: 'replaced', endedAt: now, endReason: reason } },
    { session: session ?? undefined },
  );
  const last = await IdCard.findOne({ staff: staff._id })
    .sort({ version: -1 })
    .select('version')
    .session(session);
  const version = (last?.version ?? 0) + 1;
  const [card] = await IdCard.create(
    [
      {
        staff: staff._id,
        version,
        token: newToken(),
        details,
        issuedAt: now,
        issuedBy: actor(req),
      },
    ],
    { session },
  );
  await recordAudit(
    req,
    {
      action: version === 1 ? 'idcard.issue' : 'idcard.reissue',
      entity: { type: 'Staff', id: staff._id, label: staff.name },
      after: { version, staffNumber: details.staffNumber, reason },
    },
    { session },
  );
  return card;
};

/** HR: replace the current card (details changed, or the card was lost). */
export const reissueCard = (req: Request, staffId: Id, reason?: string | null) =>
  withTransaction((session) =>
    issueCard(req, staffId, { session, reason: reason?.trim() || 'Reissued' }),
  );

/** Turn off a person's card (they left, or were anonymised). */
export const revokeCards = async (
  req: Request | null,
  staffId: Id,
  reason: string,
  session: ClientSession | null = null,
) => {
  const res = await IdCard.updateMany(
    { staff: staffId, status: 'active' },
    { $set: { status: 'revoked', endedAt: new Date(), endReason: reason } },
    { session: session ?? undefined },
  );
  if (res.modifiedCount) {
    await recordAudit(
      req,
      {
        action: 'idcard.revoke',
        entity: { type: 'Staff', id: staffId },
        after: { reason },
      },
      { session },
    );
  }
};

/** Cards for current staff who have none yet (people added before cards existed). */
export const issueMissingCards = async () => {
  const withCard = await IdCard.distinct('staff', { status: 'active' });
  const people = await Staff.find({
    _id: { $nin: withCard },
    role: { $ne: 'admin' },
    status: { $ne: 'terminated' },
    anonymisedAt: null,
  })
    .select('_id')
    .lean();
  for (const p of people) await issueCard(null, p._id);
  return people.length;
};

const presentCard = (c: InstanceType<typeof IdCard>) => ({
  _id: String(c._id),
  version: c.version,
  status: c.status,
  issuedAt: c.issuedAt,
  issuedBy: c.issuedBy?.name ?? null,
  printedAt: c.printedAt ?? null,
  printedBy: c.printedBy?.name ?? null,
  asset: c.asset ? String(c.asset) : null,
  endedAt: c.endedAt ?? null,
  endReason: c.endReason ?? null,
});

/** The card screen: current card, what's changed since, and past cards. */
export const cardView = async (staffId: Id, { history = false } = {}) => {
  const { staff, details } = await currentDetails(staffId);
  const cards = await IdCard.find({ staff: staff._id }).sort({ version: -1 });
  const active = cards.find((c) => c.status === 'active') ?? null;
  const { idCard } = await getSettings();
  return {
    person: { _id: String(staff._id), ...details, status: staff.status ?? 'active' },
    company: COMPANY,
    returnAddress: idCard.returnAddress,
    card: active
      ? {
          ...presentCard(active),
          verifyUrl: verifyUrl(active.token),
          changes: changedSince(active, details),
        }
      : null,
    history: history ? cards.map(presentCard) : undefined,
  };
};

/** HR: the card was printed. Adds it to the asset register, assigned to them. */
export const markPrinted = async (req: Request, staffId: Id) => {
  const { staff, details } = await currentDetails(staffId);
  const card = await IdCard.findOne({ staff: staff._id, status: 'active' });
  if (!card) throw new AppError('This person has no ID card yet. Issue one first.');
  if (card.printedAt) throw new AppError('This card is already marked as printed');
  const changes = changedSince(card, details);
  if (changes.length)
    throw new AppError(`Their ${changes.join(', ')} changed. Reissue the card first.`);

  const asset = await createAsset(req, {
    name: `Staff ID card (version ${card.version})`,
    category: 'id_card',
    serialNumber: `${details.staffNumber ?? String(staff._id)}-V${card.version}`,
    condition: 'new',
  });
  await assignAsset(req, asset._id, String(staff._id), `ID card for ${staff.name}`);
  card.printedAt = new Date();
  card.printedBy = actor(req);
  card.asset = asset._id;
  await card.save();
  await recordAudit(req, {
    action: 'idcard.print',
    entity: { type: 'Staff', id: staff._id, label: staff.name },
    after: { version: card.version, asset: asset.tag },
  });
  return presentCard(card);
};

/** Current, up-to-date cards that haven't been printed: for batch printing. */
export const cardsToPrint = async () => {
  const cards = await IdCard.find({ status: 'active', printedAt: null })
    .sort({ issuedAt: 1 })
    .limit(500);
  const out = [];
  for (const c of cards) {
    const { staff, details } = await currentDetails(c.staff);
    if (staff.status === 'terminated') continue;
    out.push({
      staff: { _id: String(staff._id), ...details },
      card: presentCard(c),
      changes: changedSince(c, details),
    });
  }
  return out;
};

/** Everything needed to draw one person's card, refusing an out-of-date card. */
const printData = async (staffId: Id): Promise<CardData> => {
  const { staff, details } = await currentDetails(staffId);
  const card = await IdCard.findOne({ staff: staff._id, status: 'active' });
  if (!card) throw new AppError(`${staff.name} has no ID card yet`);
  const changes = changedSince(card, details);
  if (changes.length)
    throw new AppError(
      `${staff.name}â€™s ${changes.join(', ')} changed since the card was issued. Reissue it first.`,
    );
  const { idCard } = await getSettings();
  return {
    company: COMPANY,
    name: details.name,
    jobTitle: details.jobTitle,
    department: details.department,
    staffNumber: details.staffNumber,
    photo: staff.photo ? await photoBytes(staff.photo, 'l') : null,
    verifyUrl: verifyUrl(card.token),
    issuedAt: card.issuedAt,
    returnAddress: idCard.returnAddress,
  };
};

export const cardPdfFor = async (staffId: Id) => {
  const data = await printData(staffId);
  return { pdf: await cardPdf(data), name: data.name, staffNumber: data.staffNumber };
};

export const SHEET_LIMIT = 45;

export const sheetPdfFor = async (staffIds: string[]) => {
  const ids = [...new Set(staffIds)];
  if (!ids.length) throw new AppError('Choose at least one person');
  if (ids.length > SHEET_LIMIT)
    throw new AppError(`Print at most ${SHEET_LIMIT} cards at a time`);
  const data: CardData[] = [];
  for (const id of ids) data.push(await printData(id));
  return sheetPdf(data);
};

/**
 * The public verify page. An unknown code is null (404). An invalid card
 * says so without any personal details.
 */
export const verifyCard = async (token: string) => {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const card = await IdCard.findOne({ token });
  if (!card) return null;
  const staff = await Staff.findById(card.staff).select(
    'name jobTitle department status anonymisedAt photo',
  );
  const valid =
    card.status === 'active' &&
    Boolean(staff) &&
    staff!.status !== 'terminated' &&
    !staff!.anonymisedAt;
  if (!valid || !staff) return { valid: false as const, company: COMPANY };
  const department = staff.department
    ? ((await Department.findById(staff.department).select('name'))?.name ?? null)
    : null;
  return {
    valid: true as const,
    company: COMPANY,
    name: staff.name,
    jobTitle: staff.jobTitle ?? null,
    department,
    hasPhoto: Boolean(staff.photo),
    photo: staff.photo ?? null,
  };
};
