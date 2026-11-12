/**
 * Minimal RFC 4180 CSV. Values are kept as text (unlike spreadsheet readers
 * that turn "08031234567" into a number and lose the leading zero).
 */
const BOM_CHAR = String.fromCharCode(0xfeff);

export const parseCsv = (input: string): string[][] => {
  const text = input.replace(new RegExp(`^${BOM_CHAR}`), '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop blank lines
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
};

/**
 * Neutralise spreadsheet formulas in exported text (CSV/formula injection):
 * a value starting with = + - @ (or a tab/CR) is prefixed with an apostrophe.
 */
export const safeCell = (value: string): string =>
  /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;

const quote = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/** Rows → CSV text with a BOM, so Excel opens UTF-8 (₦, accents) correctly. */
export const toCsv = (rows: Array<Array<string | number | null | undefined>>): string =>
  BOM_CHAR +
  rows
    .map((r) =>
      r
        .map((v) =>
          quote(v == null ? '' : typeof v === 'number' ? String(v) : safeCell(v)),
        )
        .join(','),
    )
    .join('\r\n') +
  '\r\n';
