import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { formatMonthKey } from '../lib/time.js';
import type { departmentDashboard, hrDashboard } from './analyticsService.js';

/**
 * Report files [3.9]: an Excel workbook (one sheet per section) and a short
 * PDF summary, for the HR report and for one department. Built from the
 * same data the dashboards show. Helvetica has no naira sign, so PDFs use
 * "NGN".
 */
export const COMPANY = 'StarTech One Nigeria Limited';
type Hr = Awaited<ReturnType<typeof hrDashboard>>;
type Dept = NonNullable<Awaited<ReturnType<typeof departmentDashboard>>>;
type Cell = string | number | null | undefined;

const label = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const pctText = (n: number | null | undefined) => (n == null ? '' : `${n}%`);
const money = (n: number) => `NGN ${Math.round(n).toLocaleString('en-NG')}`;

const sheet = (
  wb: ExcelJS.Workbook,
  name: string,
  header: string[],
  rows: Cell[][],
  numberCols: number[] = [],
) => {
  const ws = wb.addWorksheet(name);
  ws.addRow(header).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c, i) => {
    c.width = i === 0 ? 26 : 16;
    if (numberCols.includes(i + 1)) c.numFmt = '#,##0';
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};

// ---------- Excel ----------

export const hrWorkbook = async (d: Hr) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = COMPANY;
  sheet(
    wb,
    'Summary',
    ['Measure', 'Value'],
    [
      ['Headcount', d.snapshot.headcount],
      ['On probation', d.snapshot.onProbation],
      ['Average tenure (years)', d.snapshot.averageTenureYears],
      [
        `Exits (${formatMonthKey(d.months[0])} to ${formatMonthKey(d.months[d.months.length - 1])})`,
        d.turnover.exits,
      ],
      ['Turnover over the period', pctText(d.turnover.rate)],
      ...d.snapshot.byDepartment.map((x) => [`Headcount: ${x.name}`, x.count] as Cell[]),
    ],
  );
  sheet(
    wb,
    'Headcount',
    ['Month', 'Headcount', 'Hires', 'Exits', 'Voluntary exits', 'Turnover %'],
    d.people.map((m) => [
      formatMonthKey(m.month),
      m.headcount,
      m.hires,
      m.exits,
      m.voluntaryExits,
      m.turnover,
    ]),
  );
  sheet(
    wb,
    'Attendance',
    ['Month', 'On time', 'Late', 'Absent', 'On leave', 'Attendance %', 'Punctuality %'],
    d.attendance.map((m) => [
      formatMonthKey(m.month),
      m.present,
      m.late,
      m.absent,
      m.leave,
      m.attendanceRate,
      m.punctuality,
    ]),
  );
  sheet(
    wb,
    `Leave ${d.year}`,
    ['Leave type', 'Days credited', 'Days used', 'Used %'],
    d.leave.map((l) => [label(l.leaveType), l.credited, l.used, l.utilisation]),
  );
  if (d.payroll) {
    sheet(
      wb,
      'Payroll cost',
      [
        'Month',
        'Status',
        'People paid',
        'Gross (NGN)',
        'Net (NGN)',
        'PAYE (NGN)',
        'Employer cost (NGN)',
      ],
      d.payroll.map((m) => [
        formatMonthKey(m.month),
        m.status ?? 'No payroll',
        m.headcount,
        m.gross,
        m.net,
        m.paye,
        m.employerCost,
      ]),
      [4, 5, 6, 7],
    );
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
};

export const departmentWorkbook = async (d: Dept) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = COMPANY;
  sheet(
    wb,
    'People',
    [
      'Name',
      'Job title',
      'Attendance % this month',
      'Late',
      'Absent',
      'Leave days this year',
      'Open tasks',
      'Overdue tasks',
    ],
    d.people.map((p) => [
      p.name,
      p.jobTitle,
      p.attendanceRate,
      p.late,
      p.absent,
      p.leaveDaysThisYear,
      p.openTasks,
      p.overdueTasks,
    ]),
  );
  sheet(
    wb,
    'Attendance',
    ['Month', 'On time', 'Late', 'Absent', 'On leave', 'Attendance %', 'Punctuality %'],
    d.attendance.map((m) => [
      formatMonthKey(m.month),
      m.present,
      m.late,
      m.absent,
      m.leave,
      m.attendanceRate,
      m.punctuality,
    ]),
  );
  sheet(
    wb,
    `Leave ${d.year}`,
    ['Leave type', 'Days credited', 'Days used', 'Used %'],
    d.leave.map((l) => [label(l.leaveType), l.credited, l.used, l.utilisation]),
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
};

// ---------- PDF ----------

const pdf = (
  title: string,
  build: (
    doc: PDFKit.PDFDocument,
    table: (header: string[], rows: Cell[][]) => void,
  ) => void,
) =>
  new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const ink = '#17203D';
    const muted = '#5D6584';
    doc.fillColor('#2D3C99').font('Helvetica-Bold').fontSize(16).text(COMPANY);
    doc.fillColor(ink).fontSize(13).text(title);
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(9)
      .text(`Generated ${new Date().toISOString().slice(0, 10)}`);
    doc.moveDown(1);
    const table = (header: string[], rows: Cell[][]) => {
      const left = 48;
      const width = 499;
      const col = width / header.length;
      const line = (cells: Cell[], bold = false) => {
        if (doc.y > 760) doc.addPage();
        const y = doc.y;
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .fillColor(bold ? muted : ink);
        cells.forEach((c, i) =>
          doc.text(c == null ? '' : String(c), left + i * col, y, {
            width: col - 6,
            align: i === 0 ? 'left' : 'right',
          }),
        );
        doc.y = y + 15;
      };
      line(header, true);
      for (const r of rows) line(r);
      doc.x = left;
      doc.moveDown(1);
    };
    build(doc, table);
    doc.end();
  });

const heading = (doc: PDFKit.PDFDocument, text: string) => {
  if (doc.y > 700) doc.addPage();
  doc.x = 48;
  doc.fillColor('#17203D').font('Helvetica-Bold').fontSize(11).text(text);
  doc.moveDown(0.4);
};

export const hrPdf = (d: Hr) =>
  pdf(
    `HR report: ${formatMonthKey(d.months[0])} to ${formatMonthKey(d.months[d.months.length - 1])}`,
    (doc, table) => {
      heading(doc, 'At a glance');
      table(
        ['Measure', 'Value'],
        [
          ['Headcount', d.snapshot.headcount],
          ['On probation', d.snapshot.onProbation],
          ['Average tenure', `${d.snapshot.averageTenureYears} years`],
          ['Exits in the period', d.turnover.exits],
          ['Turnover in the period', pctText(d.turnover.rate)],
        ],
      );
      heading(doc, 'Headcount by department');
      table(
        ['Department', 'People'],
        d.snapshot.byDepartment.map((x) => [x.name, x.count]),
      );
      heading(doc, 'Headcount and turnover by month');
      table(
        ['Month', 'Headcount', 'Hires', 'Exits', 'Turnover'],
        d.people.map((m) => [
          formatMonthKey(m.month),
          m.headcount,
          m.hires,
          m.exits,
          pctText(m.turnover),
        ]),
      );
      heading(doc, 'Attendance by month');
      table(
        ['Month', 'Attendance', 'Punctuality', 'Absent days'],
        d.attendance.map((m) => [
          formatMonthKey(m.month),
          pctText(m.attendanceRate),
          pctText(m.punctuality),
          m.absent,
        ]),
      );
      heading(doc, `Leave used in ${d.year}`);
      table(
        ['Leave type', 'Credited', 'Used', 'Used %'],
        d.leave.map((l) => [
          label(l.leaveType),
          l.credited,
          l.used,
          pctText(l.utilisation),
        ]),
      );
      if (d.payroll) {
        heading(doc, 'Payroll cost');
        table(
          ['Month', 'People', 'Gross', 'Employer cost'],
          d.payroll
            .filter((m) => m.status)
            .map((m) => [
              formatMonthKey(m.month),
              m.headcount,
              money(m.gross),
              money(m.employerCost),
            ]),
        );
      }
    },
  );

export const departmentPdf = (d: Dept) =>
  pdf(`${d.department.name}: team report`, (doc, table) => {
    heading(doc, 'Today');
    table(
      ['On time', 'Late', 'Absent', 'On leave', 'Not in yet'],
      [[d.today.present, d.today.late, d.today.absent, d.today.leave, d.today.notIn]],
    );
    heading(doc, 'People this month');
    table(
      ['Name', 'Attendance', 'Late', 'Absent', 'Leave (yr)', 'Open tasks'],
      d.people.map((p) => [
        p.name,
        pctText(p.attendanceRate),
        p.late,
        p.absent,
        p.leaveDaysThisYear,
        p.openTasks,
      ]),
    );
    heading(doc, 'Attendance by month');
    table(
      ['Month', 'Attendance', 'Punctuality', 'Absent days'],
      d.attendance.map((m) => [
        formatMonthKey(m.month),
        pctText(m.attendanceRate),
        pctText(m.punctuality),
        m.absent,
      ]),
    );
  });
