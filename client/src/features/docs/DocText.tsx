import { Fragment, type ReactNode } from 'react';
import { Lightbulb } from 'lucide-react';

import { parseDoc, type Block } from './parseDoc';

/** **bold** only */
const Inline = ({ text }: { text: string }) => (
  <>
    {text.split(/(\*\*[^*]+\*\*)/g).map((part, k) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={k} className="font-[620] text-ink">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <Fragment key={k}>{part}</Fragment>
      ),
    )}
  </>
);

const render = (b: Block, k: number): ReactNode => {
  switch (b.kind) {
    case 'h':
      return (
        <h4 key={k} className="mt-2 font-[620] text-ink">
          {b.text}
        </h4>
      );
    case 'ul':
      return (
        <ul key={k} className="flex list-disc flex-col gap-1.5 pl-5 marker:text-muted">
          {b.items.map((t, j) => (
            <li key={j}>
              <Inline text={t} />
            </li>
          ))}
        </ul>
      );
    case 'ol':
      return (
        <ol
          key={k}
          className="flex list-decimal flex-col gap-1.5 pl-5 marker:font-[560] marker:text-adire"
        >
          {b.items.map((t, j) => (
            <li key={j} className="pl-1">
              <Inline text={t} />
            </li>
          ))}
        </ol>
      );
    case 'table':
      return (
        <div key={k} className="overflow-x-auto rounded-control border border-line">
          <table className="w-full min-w-[28rem] border-collapse text-left text-sm">
            <thead className="bg-surface-2">
              <tr>
                {b.head.map((h, j) => (
                  <th key={j} scope="col" className="px-3 py-2 font-[620] text-ink">
                    <Inline text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r} className="border-t border-line align-top">
                  {row.map((c, j) => (
                    <td key={j} className="px-3 py-2">
                      <Inline text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'tip':
      return (
        <p
          key={k}
          className="flex gap-2.5 rounded-control bg-adire-soft px-3.5 py-2.5 text-ink"
        >
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-adire" aria-hidden />
          <span>
            <Inline text={b.text} />
          </span>
        </p>
      );
    default:
      return (
        <p key={k}>
          <Inline text={b.text} />
        </p>
      );
  }
};

export const DocText = ({ body }: { body: string }) => (
  <div className="flex flex-col gap-3 leading-relaxed text-ink/90">
    {parseDoc(body).map(render)}
  </div>
);
