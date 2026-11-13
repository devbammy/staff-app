import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

/**
 * Small single-series charts [3.9]. One colour (the brand token), so they
 * follow dark mode; recessive gridlines; a hover tooltip on every mark;
 * and a "Show as table" view so nothing depends on seeing the chart.
 * Several measures are shown as separate charts (small multiples), never
 * on two axes.
 */
export interface Point {
  /** Short axis label, e.g. 'May' */
  label: string;
  /** Unambiguous name for tooltips and the table, e.g. 'May 2026' */
  full?: string;
  value: number | null;
  /** Tooltip / table text for the value */
  display?: string;
  /** Drawn lighter with a dashed outline: not final (e.g. a draft payroll) */
  provisional?: boolean;
}

const W = 600;
const H = 200;
// Right padding leaves room for the last axis label
const PAD = { top: 12, right: 24, bottom: 26, left: 44 };

const niceMax = (max: number) => {
  if (max <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  const f = max / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp;
};

const Frame = ({
  title,
  summary,
  points,
  children,
  valueHeader,
  note,
}: {
  title: string;
  summary?: ReactNode;
  points: Point[];
  children: ReactNode;
  valueHeader: string;
  note?: ReactNode;
}) => {
  const [table, setTable] = useState(false);
  const id = useId();
  return (
    <figure className="flex min-w-0 flex-col gap-2" aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <figcaption id={id} className="font-[560]">
          {title}
        </figcaption>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={table}
          onClick={() => setTable(!table)}
        >
          {table ? 'Show as chart' : 'Show as table'}
        </Button>
      </div>
      {summary ? <div className="text-sm text-muted">{summary}</div> : null}
      {table ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1.5 font-normal">Month</th>
              <th className="py-1.5 text-right font-normal">{valueHeader}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {points.map((p) => (
              <tr key={p.label}>
                <td className="py-1.5">
                  {p.full ?? p.label}
                  {p.provisional ? (
                    <span className="text-muted"> (not final)</span>
                  ) : null}
                </td>
                <td className="py-1.5 text-right tabular">
                  {p.value == null ? '—' : (p.display ?? p.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        children
      )}
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </figure>
  );
};

const Axis = ({ max, format }: { max: number; format: (n: number) => string }) => (
  <g aria-hidden>
    {/* The halfway line only when it's a whole number (no "1, 1, 0" on counts) */}
    {[0, 0.5, 1]
      .filter((t) => Number.isInteger(max * t))
      .map((t) => {
        const y = PAD.top + (1 - t) * (H - PAD.top - PAD.bottom);
        return (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y}
              y2={y}
              className="stroke-line"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 6}
              y={y + 4}
              textAnchor="end"
              className="fill-muted text-[11px]"
            >
              {format(max * t)}
            </text>
          </g>
        );
      })}
  </g>
);

const Tip = ({ x, y, text }: { x: number; y: number; text: string }) => {
  const w = Math.max(64, text.length * 6.6 + 16);
  const left = Math.min(Math.max(x - w / 2, 0), W - w);
  return (
    <g pointerEvents="none">
      <rect
        x={left}
        y={Math.max(y - 30, 0)}
        width={w}
        height={22}
        rx={4}
        className="fill-ink"
      />
      <text
        x={left + w / 2}
        y={Math.max(y - 30, 0) + 15}
        textAnchor="middle"
        className="fill-paper text-[11px] tabular"
      >
        {text}
      </text>
    </g>
  );
};

/** Vertical columns, one per period. */
export const ColumnChart = ({
  title,
  summary,
  points,
  format = (n) => String(Math.round(n)),
  valueHeader = 'Value',
  max: fixedMax,
  note,
}: {
  title: string;
  summary?: ReactNode;
  points: Point[];
  format?: (n: number) => string;
  valueHeader?: string;
  max?: number;
  note?: ReactNode;
}) => {
  const [hover, setHover] = useState<number | null>(null);
  const max = fixedMax ?? niceMax(Math.max(0, ...points.map((p) => p.value ?? 0)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(points.length, 1);
  const barW = Math.min(36, slot * 0.6);
  return (
    <Frame
      title={title}
      summary={summary}
      points={points}
      valueHeader={valueHeader}
      note={note}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${title}. Use Show as table for the values.`}
      >
        <Axis max={max} format={format} />
        {points.map((p, i) => {
          const x = PAD.left + slot * i + (slot - barW) / 2;
          const h =
            p.value == null ? 0 : Math.max((p.value / max) * plotH, p.value > 0 ? 2 : 0);
          const y = PAD.top + plotH - h;
          return (
            <g
              key={p.label}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              {/* Hit area wider than the mark */}
              <rect
                x={PAD.left + slot * i}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
              />
              {h > 0 ? (
                <path
                  d={`M${x},${y + plotH * 0 + h}V${y + Math.min(4, h)}Q${x},${y} ${x + Math.min(4, barW / 2)},${y}H${x + barW - Math.min(4, barW / 2)}Q${x + barW},${y} ${x + barW},${y + Math.min(4, h)}V${y + h}Z`}
                  className={cn(
                    p.provisional ? 'fill-adire-soft stroke-adire' : 'fill-adire',
                    hover === i && !p.provisional && 'fill-adire-strong',
                  )}
                  strokeDasharray={p.provisional ? '3 2' : undefined}
                  strokeWidth={p.provisional ? 1 : 0}
                />
              ) : null}
              <text
                x={x + barW / 2}
                y={H - 8}
                textAnchor="middle"
                className="fill-muted text-[11px]"
              >
                {p.label}
              </text>
            </g>
          );
        })}
        {hover != null && points[hover]
          ? (() => {
              const p = points[hover];
              const x = PAD.left + slot * hover + slot / 2;
              const h = p.value == null ? 0 : (p.value / max) * plotH;
              return (
                <Tip
                  x={x}
                  y={PAD.top + plotH - h}
                  text={`${p.full ?? p.label}: ${p.value == null ? 'no data' : (p.display ?? format(p.value))}${p.provisional ? ' (not final)' : ''}`}
                />
              );
            })()
          : null}
      </svg>
    </Frame>
  );
};

/** A line over periods with a hover crosshair. */
export const LineChart = ({
  title,
  summary,
  points,
  format = (n) => String(Math.round(n)),
  valueHeader = 'Value',
}: {
  title: string;
  summary?: ReactNode;
  points: Point[];
  format?: (n: number) => string;
  valueHeader?: string;
}) => {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...points.map((p) => p.value ?? 0)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const step = points.length > 1 ? plotW / (points.length - 1) : 0;
  const xy = points.map((p, i) => ({
    x: PAD.left + step * i,
    y: PAD.top + plotH - ((p.value ?? 0) / max) * plotH,
    p,
  }));
  const path = xy.map((q, i) => `${i ? 'L' : 'M'}${q.x},${q.y}`).join('');
  return (
    <Frame title={title} summary={summary} points={points} valueHeader={valueHeader}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${title}. Use Show as table for the values.`}
        onMouseLeave={() => setHover(null)}
      >
        <Axis max={max} format={format} />
        <path
          d={path}
          fill="none"
          className="stroke-adire"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {xy.map((q, i) => (
          <g key={q.p.label} onMouseEnter={() => setHover(i)}>
            <rect
              x={q.x - step / 2}
              y={PAD.top}
              width={Math.max(step, 12)}
              height={plotH}
              fill="transparent"
            />
            <text
              x={q.x}
              y={H - 8}
              textAnchor="middle"
              className="fill-muted text-[11px]"
            >
              {q.p.label}
            </text>
          </g>
        ))}
        {hover != null && xy[hover] ? (
          <g pointerEvents="none">
            <line
              x1={xy[hover].x}
              x2={xy[hover].x}
              y1={PAD.top}
              y2={PAD.top + plotH}
              className="stroke-muted"
              strokeWidth={1}
            />
            <circle
              cx={xy[hover].x}
              cy={xy[hover].y}
              r={4.5}
              className="fill-adire stroke-surface"
              strokeWidth={2}
            />
            <Tip
              x={xy[hover].x}
              y={xy[hover].y}
              text={`${xy[hover].p.full ?? xy[hover].p.label}: ${xy[hover].p.display ?? format(xy[hover].p.value ?? 0)}`}
            />
          </g>
        ) : null}
        {/* Last value labelled directly */}
        {xy.length ? (
          <circle
            cx={xy[xy.length - 1].x}
            cy={xy[xy.length - 1].y}
            r={4}
            className="fill-adire stroke-surface"
            strokeWidth={2}
          />
        ) : null}
      </svg>
    </Frame>
  );
};

/** Horizontal bars for a few named groups (e.g. headcount by department). */
export const BarList = ({
  items,
  format = (n) => String(n),
  label,
}: {
  items: Array<{ name: string; value: number }>;
  format?: (n: number) => string;
  label: string;
}) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="flex flex-col gap-2" aria-label={label}>
      {items.map((i) => (
        <li
          key={i.name}
          className="grid grid-cols-[minmax(6rem,10rem)_1fr_4rem] items-center gap-3 text-sm"
        >
          <span className="truncate">{i.name}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-ink/[0.06]" aria-hidden>
            <span
              className="block h-full rounded-full bg-adire"
              style={{ width: `${(i.value / max) * 100}%` }}
            />
          </span>
          <span className="text-right tabular">{format(i.value)}</span>
        </li>
      ))}
    </ul>
  );
};
