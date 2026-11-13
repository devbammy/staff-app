import PDFDocument from 'pdfkit';

/**
 * Offer letter PDF [3.6]. Built-in Helvetica has no naira sign, so amounts
 * use "NGN" (as on payslips).
 */
export interface OfferLetterData {
  company: string;
  date: Date;
  candidate: string;
  jobTitle: string;
  department: string;
  employmentType: string;
  salary: number;
  startDate: Date;
  probationMonths: number;
  manager?: string | null;
  location?: string | null;
  expiresAt?: Date | null;
  terms?: string | null;
  signedBy: string;
}

const money = (n: number) =>
  `NGN ${n.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Work dates are UTC midnight of the Lagos day
const day = (d: Date) =>
  d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const TYPE: Record<string, string> = {
  full_time: 'full-time',
  part_time: 'part-time',
  contract: 'fixed-term contract',
  intern: 'internship',
};

export const offerLetterPdf = (d: OfferLetterData): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 60,
      info: { Title: `Offer of employment: ${d.candidate}` },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const ink = '#17203D';
    const muted = '#5D6584';
    const indigo = '#2D3C99';
    const first = d.candidate.trim().split(/\s+/)[0];

    doc.fillColor(indigo).font('Helvetica-Bold').fontSize(18).text(d.company);
    doc.moveDown(0.2).fillColor(muted).font('Helvetica').fontSize(10).text(day(d.date));
    doc
      .moveDown(1.5)
      .fillColor(ink)
      .font('Helvetica-Bold')
      .fontSize(14)
      .text('Offer of employment');
    doc.moveDown(1).font('Helvetica').fontSize(11).text(`Dear ${first},`);
    doc
      .moveDown(0.8)
      .text(
        `We are pleased to offer you the position of ${d.jobTitle} in our ${d.department} team, on a ${TYPE[d.employmentType] ?? d.employmentType} basis. The main terms are below.`,
        { lineGap: 3 },
      );

    doc.moveDown(1);
    const rows: Array<[string, string]> = [
      ['Position', d.jobTitle],
      ['Department', d.department],
      ['Start date', day(d.startDate)],
      ['Monthly gross salary', money(d.salary)],
      ['Probation', d.probationMonths ? `${d.probationMonths} months` : 'None'],
      ...(d.manager ? ([['Reporting to', d.manager]] as Array<[string, string]>) : []),
      ...(d.location ? ([['Place of work', d.location]] as Array<[string, string]>) : []),
    ];
    const x = doc.x;
    for (const [label, value] of rows) {
      const y = doc.y;
      doc.fillColor(muted).fontSize(10).text(label, x, y, { width: 160 });
      doc
        .fillColor(ink)
        .fontSize(11)
        .text(value, x + 170, y, { width: 300 });
      doc.moveDown(0.5);
    }
    doc.x = x;

    doc.moveDown(1).fillColor(ink).fontSize(11);
    doc.text(
      'Your salary is paid monthly, less PAYE tax, pension, NHF and other deductions required by law. Full terms are in your contract of employment and the staff handbook.',
      { lineGap: 3 },
    );
    if (d.terms) doc.moveDown(0.8).text(d.terms, { lineGap: 3 });
    doc
      .moveDown(0.8)
      .text(
        d.expiresAt
          ? `Please confirm whether you accept this offer by ${day(d.expiresAt)}.`
          : 'Please confirm whether you accept this offer.',
        { lineGap: 3 },
      );
    doc.moveDown(0.8).text(`We look forward to welcoming you, ${first}.`);
    doc.moveDown(2).text('Yours sincerely,');
    doc.moveDown(2).font('Helvetica-Bold').text(d.signedBy);
    doc.font('Helvetica').fillColor(muted).text(`For ${d.company}`);

    doc.moveDown(3).fillColor(ink).font('Helvetica-Bold').text('Acceptance');
    doc
      .font('Helvetica')
      .moveDown(0.5)
      .text(`I, ${d.candidate}, accept this offer on the terms above.`)
      .moveDown(1.5)
      .text('Signature: ______________________     Date: ______________');
    doc.end();
  });
