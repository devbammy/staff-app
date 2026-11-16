import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

/**
 * Staff ID card PDFs [ID cards]. Portrait, the standard bank-card size
 * (54 x 85.6 mm), white with one brand colour. Built-in Helvetica only.
 *
 * - cardPdf: one person, two pages (front, back) at card size, for a card
 *   printer.
 * - sheetPdf: A4, up to 9 cards per page with cut marks. Fronts on one page,
 *   then backs on the next, mirrored so they line up when printed on both
 *   sides (flip on the long edge).
 */
export interface CardData {
  company: string;
  name: string;
  jobTitle?: string | null;
  department?: string | null;
  staffNumber?: string | null;
  photo?: Buffer | null;
  verifyUrl: string;
  issuedAt: Date;
  returnAddress: string;
}

const MM = 72 / 25.4;
export const CARD_W = 54 * MM; // 153.07pt
export const CARD_H = 85.6 * MM; // 242.65pt

const BRAND = '#07689F';
const INK = '#17203D';
const MUTED = '#5D6584';
const SOFT = '#EAF2F8';
const PAD = 12;

const LOGO = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../assets/logo.png',
);
const LOGO_RATIO = 1458 / 379;

type Doc = PDFKit.PDFDocument;

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

const formatIssued = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Lagos',
  }).format(d);

const band = (doc: Doc) => {
  doc.rect(0, CARD_H - 6, CARD_W, 6).fill(BRAND);
};

/** Fit text in `width` and at most `lines` lines, shrinking down to `min`. */
const fitSize = (doc: Doc, text: string, width: number, start: number, min: number) => {
  let size = start;
  for (; size > min; size -= 0.5) {
    doc.fontSize(size);
    if (doc.heightOfString(text, { width }) <= size * 1.25 * 2) break;
  }
  return size;
};

const drawFront = (doc: Doc, d: CardData) => {
  const inner = CARD_W - PAD * 2;
  doc.rect(0, 0, CARD_W, CARD_H).fill('#FFFFFF');
  doc.image(LOGO, PAD, 13, { height: 12, width: 12 * LOGO_RATIO });

  // Measure the text first: a two-line name takes height from the photo,
  // so nothing ever runs into the staff number
  doc.font('Helvetica-Bold');
  const size = fitSize(doc, d.name, inner, 11.5, 8.5);
  doc.fontSize(size);
  const nameH = doc.heightOfString(d.name, { width: inner, lineGap: 0 });
  const metaLines = [d.jobTitle, d.department].filter(Boolean).length;
  const textH = nameH + 2 + metaLines * 10;
  const top = 36;
  const textLimit = CARD_H - 30;
  const photoH = Math.min(inner, textLimit - textH - 10 - top);

  // Photo with soft corners, filling the width
  doc.save();
  doc.roundedRect(PAD, top, inner, photoH, 8).clip();
  if (d.photo) {
    doc.image(d.photo, PAD, top, {
      cover: [inner, photoH],
      align: 'center',
      valign: 'center',
    });
  } else {
    doc.rect(PAD, top, inner, photoH).fill(SOFT);
    doc
      .fillColor(BRAND)
      .font('Helvetica-Bold')
      .fontSize(40)
      .text(initials(d.name), PAD, top + photoH / 2 - 20, {
        width: inner,
        align: 'center',
      });
  }
  doc.restore();

  // Name, title, department
  let y = top + photoH + 10;
  doc.font('Helvetica-Bold');
  doc.fillColor(INK).fontSize(size).text(d.name, PAD, y, { width: inner, lineGap: 0 });
  y = doc.y + 2;
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
  for (const line of [d.jobTitle, d.department]) {
    if (!line) continue;
    doc.text(line, PAD, y, { width: inner, lineBreak: false, ellipsis: true });
    y = doc.y + 1;
  }

  if (d.staffNumber) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(INK)
      .text(d.staffNumber, PAD, CARD_H - 22, {
        width: inner,
        characterSpacing: 0.6,
        lineBreak: false,
      });
  }
  band(doc);
};

/** QR code as vector squares (crisp at any print size). */
const drawQr = (doc: Doc, text: string, x: number, y: number, size: number) => {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const cell = size / n;
  doc.fillColor(INK);
  for (let r = 0; r < n; r += 1) {
    let c = 0;
    while (c < n) {
      if (!qr.modules.get(r, c)) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < n && qr.modules.get(r, c)) c += 1;
      // Overlap by a hair so no white seams show between squares
      doc.rect(x + start * cell, y + r * cell, (c - start) * cell + 0.05, cell + 0.05);
    }
  }
  doc.fill();
};

const drawBack = (doc: Doc, d: CardData) => {
  const inner = CARD_W - PAD * 2;
  doc.rect(0, 0, CARD_W, CARD_H).fill('#FFFFFF');
  const qr = 84;
  drawQr(doc, d.verifyUrl, (CARD_W - qr) / 2, 26, qr);
  doc
    .font('Helvetica')
    .fontSize(6.5)
    .fillColor(MUTED)
    .text('Scan to check this card', PAD, 26 + qr + 7, { width: inner, align: 'center' });

  // Two label + value pairs: who owns it, where to return it
  let y = 26 + qr + 28;
  for (const [label, value] of [
    ['This card belongs to', d.company],
    ['If found, please return to', d.returnAddress],
  ]) {
    doc.font('Helvetica').fontSize(6.5).fillColor(MUTED).text(label, PAD, y, {
      width: inner,
      align: 'center',
    });
    doc
      .font('Helvetica-Bold')
      .fillColor(INK)
      .text(value, PAD, doc.y + 1.5, { width: inner, align: 'center' });
    y = doc.y + 7;
  }

  doc
    .font('Helvetica')
    .fontSize(6)
    .fillColor(MUTED)
    .text(`Issued ${formatIssued(d.issuedAt)}`, PAD, CARD_H - 22, {
      width: inner,
      align: 'center',
      lineBreak: false,
    });
  band(doc);
};

const toBuffer = (doc: Doc): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });

/** One card at its real size: page 1 front, page 2 back. */
export const cardPdf = (d: CardData): Promise<Buffer> => {
  const doc = new PDFDocument({
    size: [CARD_W, CARD_H],
    margin: 0,
    autoFirstPage: false,
    info: { Title: `ID card ${d.name}` },
  });
  doc.addPage();
  drawFront(doc, d);
  doc.addPage();
  drawBack(doc, d);
  return toBuffer(doc);
};

// A4 sheet: 3 x 3 cards, no gaps (one cut between neighbours)
const A4 = { w: 595.28, h: 841.89 };
export const SHEET_COLS = 3;
export const SHEET_ROWS = 3;
const GRID_X = (A4.w - CARD_W * SHEET_COLS) / 2;
const GRID_Y = (A4.h - CARD_H * SHEET_ROWS) / 2;

const cutMarks = (doc: Doc, rows: number) => {
  const len = 10;
  const gap = 3;
  doc.lineWidth(0.4).strokeColor('#9AA3C2');
  const bottom = GRID_Y + CARD_H * rows;
  for (let c = 0; c <= SHEET_COLS; c += 1) {
    const x = GRID_X + CARD_W * c;
    doc
      .moveTo(x, GRID_Y - gap - len)
      .lineTo(x, GRID_Y - gap)
      .stroke();
    doc
      .moveTo(x, bottom + gap)
      .lineTo(x, bottom + gap + len)
      .stroke();
  }
  const right = GRID_X + CARD_W * SHEET_COLS;
  for (let r = 0; r <= rows; r += 1) {
    const y = GRID_Y + CARD_H * r;
    doc
      .moveTo(GRID_X - gap - len, y)
      .lineTo(GRID_X - gap, y)
      .stroke();
    doc
      .moveTo(right + gap, y)
      .lineTo(right + gap + len, y)
      .stroke();
  }
};

const placed = (doc: Doc, x: number, y: number, draw: () => void) => {
  doc.save();
  doc.translate(x, y);
  doc.rect(0, 0, CARD_W, CARD_H).clip();
  draw();
  doc.restore();
};

/** Many cards on A4 for an office printer, fronts then mirrored backs. */
export const sheetPdf = (cards: CardData[]): Promise<Buffer> => {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: 'ID cards' },
  });
  const perPage = SHEET_COLS * SHEET_ROWS;
  for (let start = 0; start < cards.length; start += perPage) {
    const batch = cards.slice(start, start + perPage);
    const rows = Math.ceil(batch.length / SHEET_COLS);
    doc.addPage();
    batch.forEach((d, i) => {
      const c = i % SHEET_COLS;
      const r = Math.floor(i / SHEET_COLS);
      placed(doc, GRID_X + c * CARD_W, GRID_Y + r * CARD_H, () => drawFront(doc, d));
    });
    cutMarks(doc, rows);
    doc.addPage();
    batch.forEach((d, i) => {
      // Mirrored left to right, so each back lands behind its front
      const c = SHEET_COLS - 1 - (i % SHEET_COLS);
      const r = Math.floor(i / SHEET_COLS);
      placed(doc, GRID_X + c * CARD_W, GRID_Y + r * CARD_H, () => drawBack(doc, d));
    });
    cutMarks(doc, rows);
  }
  return toBuffer(doc);
};
