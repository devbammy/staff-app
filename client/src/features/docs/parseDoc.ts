/**
 * Parses the small Markdown subset used by the docs (server/content/docs.ts):
 * paragraphs, "### " subheadings, "- " and "1. " lists, "| a | b |" tables,
 * "> " tips and **bold**. Text only: nothing is parsed as HTML.
 */
export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'tip'; text: string };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

const isRule = (line: string) => /^\|[\s|:-]+\|$/.test(line.trim());

export const parseDoc = (body: string): Block[] => {
  const blocks: Block[] = [];
  const input = body.split('\n');
  let i = 0;
  const take = (test: (l: string) => boolean) => {
    const out: string[] = [];
    while (i < input.length && test(input[i])) out.push(input[i++]);
    return out;
  };
  while (i < input.length) {
    const line = input[i];
    if (!line.trim()) {
      i += 1;
    } else if (line.startsWith('### ')) {
      blocks.push({ kind: 'h', text: line.slice(4) });
      i += 1;
    } else if (line.startsWith('- ')) {
      blocks.push({
        kind: 'ul',
        items: take((l) => l.startsWith('- ')).map((l) => l.slice(2)),
      });
    } else if (/^\d+\. /.test(line)) {
      blocks.push({
        kind: 'ol',
        items: take((l) => /^\d+\. /.test(l)).map((l) => l.replace(/^\d+\. /, '')),
      });
    } else if (line.startsWith('|')) {
      const rows = take((l) => l.startsWith('|'))
        .filter((l) => !isRule(l))
        .map(cells);
      blocks.push({ kind: 'table', head: rows[0] ?? [], rows: rows.slice(1) });
    } else if (line.startsWith('> ')) {
      blocks.push({ kind: 'tip', text: line.slice(2) });
      i += 1;
    } else {
      const text = take(
        (l) => Boolean(l.trim()) && !/^(### |- |\d+\. |\||> )/.test(l),
      ).join(' ');
      blocks.push({ kind: 'p', text });
    }
  }
  return blocks;
};
