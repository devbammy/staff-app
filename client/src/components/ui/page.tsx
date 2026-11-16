import type { ReactNode } from 'react';
import * as T from '@radix-ui/react-tabs';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { PageMeta } from '@/lib/types';
import { Button } from './button';

/** Page title row: h1 + one-line description, primary action on the right. */
export const PageHeader = ({
  title,
  description,
  actions,
  back,
  media,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  /** A photo or icon beside the title */
  media?: ReactNode;
}) => (
  <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div className="flex min-w-0 flex-col gap-1">
      {back}
      <div className="flex min-w-0 items-center gap-4">
        {media}
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-bold">{title}</h1>
          {description ? <p className="max-w-prose text-muted">{description}</p> : null}
        </div>
      </div>
    </div>
    {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
  </header>
);

/** Underline tabs (Radix: keyboard + ARIA built in). */
export const Tabs = T.Root;
export const TabsContent = T.Content;
export const TabsList = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <T.List
    className={cn('mb-5 flex gap-1 overflow-x-auto border-b border-line', className)}
  >
    {children}
  </T.List>
);
export const Tab = ({ value, children }: { value: string; children: ReactNode }) => (
  <T.Trigger
    value={value}
    className="-mb-px flex h-10 items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-3 text-sm text-muted hover:text-ink data-[state=active]:border-adire data-[state=active]:font-[560] data-[state=active]:text-ink"
  >
    {children}
  </T.Trigger>
);

/** Filters above a list. Wraps on phones. */
export const FilterBar = ({ children }: { children: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-end gap-3">{children}</div>
);

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Right-align (money, counts) */
  numeric?: boolean;
  /** Hide below md; the row's primary cell should carry the essentials */
  secondary?: boolean;
  className?: string;
}

/**
 * Records as a table on wide screens and stacked rows on phones (secondary
 * columns hidden). One surface, hairline rows.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
  caption,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  caption: string;
}) {
  if (!rows.length) return <>{empty}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn(
                  'px-5 py-2.5 font-[560]',
                  c.numeric && 'text-right',
                  c.secondary && 'hidden md:table-cell',
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn(onRowClick && 'cursor-pointer hover:bg-surface-2')}
            >
              {columns.map((c, i) => (
                <td
                  key={c.key}
                  className={cn(
                    'px-5 py-3 align-middle',
                    c.numeric && 'text-right tabular',
                    c.secondary && 'hidden md:table-cell',
                    c.className,
                  )}
                >
                  {i === 0 && onRowClick ? (
                    <button
                      type="button"
                      className="text-left hover:underline focus-visible:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRowClick(row);
                      }}
                    >
                      {c.cell(row)}
                    </button>
                  ) : (
                    c.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Pagination = ({
  meta,
  onPage,
}: {
  meta?: PageMeta;
  onPage: (page: number) => void;
}) =>
  meta && meta.pages > 1 ? (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm"
    >
      <span className="text-muted tabular">
        Page {meta.page} of {meta.pages} ({meta.total} total)
      </span>
      <div className="flex gap-2">
        <Button size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          <ChevronLeft />
          Previous
        </Button>
        <Button
          size="sm"
          disabled={meta.page >= meta.pages}
          onClick={() => onPage(meta.page + 1)}
        >
          Next
          <ChevronRight />
        </Button>
      </div>
    </nav>
  ) : null;

/** 'YYYY-MM' month stepper: ‹ November 2030 › */
export const MonthPicker = ({
  value,
  onChange,
  max,
}: {
  value: string;
  onChange: (v: string) => void;
  max?: string;
}) => {
  const shift = (delta: number) => {
    const [y, m] = value.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    onChange(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  const [y, m] = value.split('-').map(Number);
  const label = new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Month">
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Previous month"
        onClick={() => shift(-1)}
      >
        <ChevronLeft />
      </Button>
      <span className="min-w-36 text-center font-[560]" aria-live="polite">
        {label}
      </span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Next month"
        disabled={Boolean(max && value >= max)}
        onClick={() => shift(1)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
};

/** Label/value pairs, e.g. in detail sheets. */
export const DetailList = ({ items }: { items: Array<[string, ReactNode]> }) => (
  <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-2.5 text-sm">
    {items.map(([label, value]) => (
      <div key={label} className="contents">
        <dt className="text-muted">{label}</dt>
        <dd className="min-w-0 wrap-break-word">{value}</dd>
      </div>
    ))}
  </dl>
);
