import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import type { ClockWindow } from '@/lib/types';

/**
 * The Day Ribbon (docs/DESIGN.md): the working morning drawn to scale, from
 * 30 min before clock-in opens to 30 min after absence is decided.
 * - staff: where "now" is and where they clocked in
 * - admin: everyone's arrival times as a dot plot
 */
export interface Arrival {
  at: string;
  status: 'present' | 'late';
}

interface Props {
  window: ClockWindow;
  now?: Date;
  clockIn?: string | null;
  arrivals?: Arrival[];
  className?: string;
}

const MIN = 60_000;
const BIN_MINUTES = 3;
const DOT = 9;

export const DayRibbon = ({
  window: w,
  now = new Date(),
  clockIn,
  arrivals,
  className,
}: Props) => {
  const t = useMemo(
    () => ({
      opens: new Date(w.opensAt).getTime(),
      late: new Date(w.lateAt).getTime(),
      closes: new Date(w.closesAt).getTime(),
      absent: new Date(w.absentAt).getTime(),
    }),
    [w],
  );
  const start = t.opens - 30 * MIN;
  const end = t.absent + 30 * MIN;
  const pct = (ms: number) =>
    Math.min(100, Math.max(0, ((ms - start) / (end - start)) * 100));

  const nowMs = now.getTime();
  const nowInRange = nowMs >= start && nowMs <= end;
  const phase =
    nowMs < t.opens
      ? 'Clock-in has not opened yet'
      : nowMs < t.late
        ? 'Clock-in is open, on time'
        : nowMs < t.closes
          ? 'Clock-in is open, counts as late'
          : nowMs < t.absent
            ? 'Clock-in has closed'
            : 'Absences have been recorded';

  // Dot plot: stack arrivals in 3-minute bins
  const stacks = useMemo(() => {
    if (!arrivals?.length) return [];
    const bins = new Map<number, Arrival[]>();
    for (const a of arrivals) {
      const bin = Math.floor((new Date(a.at).getTime() - start) / (BIN_MINUTES * MIN));
      bins.set(bin, [...(bins.get(bin) ?? []), a]);
    }
    return [...bins.entries()].map(([bin, list]) => ({
      left: Math.min(
        100,
        Math.max(0, (((bin + 0.5) * BIN_MINUTES * MIN) / (end - start)) * 100),
      ),
      list: list.sort((a) => (a.status === 'late' ? 1 : -1)),
    }));
  }, [arrivals, start, end]);
  const tallest = Math.max(1, ...stacks.map((s) => s.list.length));
  const plotHeight = arrivals ? Math.min(120, Math.max(44, tallest * (DOT + 3) + 8)) : 0;
  const maxDots = Math.floor((plotHeight - 8) / (DOT + 3));

  const segments = [
    { key: 'before', from: start, to: t.opens, cls: 'bg-ink/[0.04]', label: null },
    {
      key: 'ontime',
      from: t.opens,
      to: t.late,
      cls: 'bg-ontime-soft',
      label: 'On time',
      dot: 'bg-ontime',
    },
    {
      key: 'late',
      from: t.late,
      to: t.closes,
      cls: 'bg-late-soft',
      label: 'Late',
      dot: 'bg-late',
    },
    {
      key: 'closed',
      from: t.closes,
      to: t.absent,
      cls: 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,color-mix(in_oklab,var(--ink)_9%,transparent)_6px_7px)]',
      label: 'Closed',
      dot: 'bg-ink/30',
    },
    {
      key: 'absent',
      from: t.absent,
      to: end,
      cls: 'bg-absent-soft/70',
      label: 'Absent',
      dot: 'bg-absent',
    },
  ];

  const marks = [t.opens, t.late, t.closes, t.absent];
  const clockInMs = clockIn ? new Date(clockIn).getTime() : null;

  const summary = `${phase}. Opens ${formatTime(t.opens)}, late from ${formatTime(
    t.late,
  )}, closes ${formatTime(t.closes)}, absence recorded at ${formatTime(t.absent)}.${
    clockIn ? ` You clocked in at ${formatTime(clockIn)}.` : ''
  }${arrivals ? ` ${arrivals.length} arrivals so far.` : ''}`;

  return (
    <figure className={cn('w-full', className)}>
      <div role="img" aria-label={summary} className="relative select-none">
        {/* Arrivals dot plot (admin) */}
        {arrivals ? (
          <div className="relative" style={{ height: plotHeight }} aria-hidden>
            {stacks.map((s) => (
              <div
                key={s.left}
                className="absolute bottom-1.5 flex -translate-x-1/2 flex-col-reverse gap-[3px]"
                style={{ left: `${s.left}%` }}
              >
                {s.list.slice(0, maxDots).map((a, i) => (
                  <span
                    key={i}
                    className={cn(
                      'block rounded-full',
                      a.status === 'late' ? 'bg-late' : 'bg-ontime',
                    )}
                    style={{ width: DOT, height: DOT }}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : clockInMs ? (
          // Label for your clock-in tick
          <div className="relative h-6" aria-hidden>
            <span
              className="absolute bottom-1 whitespace-nowrap text-xs font-[560] text-adire"
              style={{
                left: `${pct(clockInMs)}%`,
                transform: `translateX(${pct(clockInMs) > 85 ? '-100%' : pct(clockInMs) < 15 ? '0' : '-50%'})`,
              }}
            >
              You, {formatTime(clockInMs)}
            </span>
          </div>
        ) : null}

        {/* Track */}
        <div className="relative h-12 sm:h-14">
          <div className="absolute inset-0 overflow-hidden rounded-control border border-line">
            {segments.map((s) => (
              <div
                key={s.key}
                className={cn('absolute inset-y-0', s.cls)}
                style={{ left: `${pct(s.from)}%`, width: `${pct(s.to) - pct(s.from)}%` }}
              />
            ))}
            {/* Elapsed part of the morning, drawn once on load */}
            {nowMs > start ? (
              <div
                className="absolute bottom-0 left-0 h-[3px] bg-ink/70 motion-safe:animate-[needle-draw_900ms_cubic-bezier(.2,.7,.2,1)_both]"
                style={{ width: `${pct(nowMs)}%` }}
                aria-hidden
              />
            ) : null}
            {segments.map((s) =>
              s.label && s.key !== 'absent' ? (
                <span
                  key={s.key}
                  className="absolute top-1/2 hidden -translate-y-1/2 truncate px-2.5 text-xs font-[560] text-ink/60 sm:block"
                  style={{
                    left: `${pct(s.from)}%`,
                    maxWidth: `${pct(s.to) - pct(s.from)}%`,
                  }}
                  aria-hidden
                >
                  {s.label}
                </span>
              ) : null,
            )}
          </div>

          {/* Your clock-in tick */}
          {clockInMs ? (
            <div
              className="absolute -inset-y-1 w-[3px] -translate-x-1/2 origin-bottom rounded-full bg-adire motion-safe:animate-[tick-in_300ms_ease-out_both]"
              style={{ left: `${pct(clockInMs)}%` }}
              aria-hidden
            />
          ) : null}

          {/* Now needle */}
          {nowInRange ? (
            <div
              className="absolute -top-2 -bottom-2 w-px -translate-x-1/2 bg-ink"
              style={{ left: `${pct(nowMs)}%` }}
              aria-hidden
            >
              <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-full bg-ink" />
            </div>
          ) : null}
        </div>

        {/* Time scale: staggered on phones so close marks don't collide */}
        <div className="relative mt-2 h-9 text-xs text-muted tabular sm:h-5" aria-hidden>
          {marks.map((ms, i) => (
            <span
              key={ms}
              className={cn(
                'absolute -translate-x-1/2 whitespace-nowrap',
                i % 2 === 1 ? 'top-4 sm:top-0' : 'top-0',
              )}
              style={{ left: `${pct(ms)}%` }}
            >
              {formatTime(ms)}
            </span>
          ))}
        </div>

        {/* Legend on phones (segment names are inside the track from sm up) */}
        <ul
          className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted sm:hidden"
          aria-hidden
        >
          {segments.map((s) =>
            s.label ? (
              <li key={s.key} className="flex items-center gap-1.5">
                <span className={cn('size-2 rounded-full', s.dot)} />
                {s.label}
              </li>
            ) : null,
          )}
        </ul>
      </div>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
};
