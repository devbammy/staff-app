import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatWorkDate, formatWorkDay, lagosNow } from '@/lib/format';
import type { Timesheet } from '@/lib/types';
import { timeKeys, useMyTimesheet } from './hooks';

const DAY = 86_400_000;
const key = (d: Date) => d.toISOString().slice(0, 10);
const mondayOf = (dateKey: string) => {
  const d = new Date(`${dateKey}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
};

interface Row {
  date: string;
  hours: string;
  note: string;
}

const rowsFor = (weekStart: Date, sheet?: Timesheet): Row[] =>
  Array.from({ length: 7 }, (_, i) => {
    const date = key(new Date(weekStart.getTime() + i * DAY));
    const entry = sheet?.entries.find((e) => e.date.slice(0, 10) === date);
    return { date, hours: entry ? String(entry.hours) : '', note: entry?.note ?? '' };
  });

/** Weekly hours for contract and part-time staff [3.2]. */
export const TimesheetPage = () => {
  const qc = useQueryClient();
  const today = lagosNow().dateKey;
  const [weekKey, setWeekKey] = useState(() => key(mondayOf(today)));
  const weekStart = useMemo(() => new Date(`${weekKey}T00:00:00Z`), [weekKey]);
  const sheet = useMyTimesheet(weekKey);
  const [rows, setRows] = useState<Row[]>(() => rowsFor(weekStart));
  useEffect(() => setRows(rowsFor(weekStart, sheet.data)), [weekStart, sheet.data]);

  const editable =
    !sheet.data || ['new', 'draft', 'rejected'].includes(sheet.data.status);
  const total = rows.reduce((s, r) => s + (Number(r.hours) || 0), 0);
  const thisWeek = key(mondayOf(today));

  const save = useMutation({
    mutationFn: (submit: boolean) =>
      api.put<{ message: string }>('/timesheets/mine', {
        weekStart: weekKey,
        submit,
        entries: rows
          .filter((r) => r.hours !== '' && Number(r.hours) > 0)
          .map((r) => ({
            date: r.date,
            hours: Number(r.hours),
            note: r.note || undefined,
          })),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: timeKeys.myTimesheet(weekKey) });
      toast.success(
        r.message === 'Sent for approval' ? 'Sent to your team lead' : 'Draft saved',
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const shift = (weeks: number) =>
    setWeekKey(key(new Date(weekStart.getTime() + weeks * 7 * DAY)));
  const invalid = rows.some(
    (r) =>
      r.hours !== '' &&
      (Number.isNaN(Number(r.hours)) || Number(r.hours) < 0 || Number(r.hours) > 24),
  );

  return (
    <>
      <PageHeader
        title="Timesheet"
        description="Log your hours each week and send them to your team lead. Days you clocked in are filled in for you."
        actions={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous week"
              onClick={() => shift(-1)}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-40 text-center font-[560]">
              Week of {formatWorkDate(weekKey)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next week"
              disabled={weekKey >= thisWeek}
              onClick={() => shift(1)}
            >
              <ChevronRight />
            </Button>
          </div>
        }
      />
      <Surface aria-labelledby="week">
        <SurfaceHeader
          id="week"
          title={`${total.toFixed(total % 1 ? 1 : 0)} hours`}
          action={
            sheet.data && sheet.data.status !== 'new' ? (
              <StatusBadge status={sheet.data.status} />
            ) : null
          }
        >
          {sheet.data?.status === 'rejected' && sheet.data.reviewNote
            ? `Sent back: “${sheet.data.reviewNote}”. Change it and send again.`
            : sheet.data?.status === 'submitted'
              ? 'Waiting for your team lead.'
              : sheet.data?.status === 'approved'
                ? 'Approved.'
                : 'Not sent yet.'}
        </SurfaceHeader>
        {sheet.isPending ? (
          <Skeleton className="m-5 h-48" />
        ) : sheet.isError ? (
          <ErrorNote error={sheet.error} onRetry={() => sheet.refetch()} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r, i) => {
              const future = r.date > today;
              return (
                <li
                  key={r.date}
                  className="grid grid-cols-[7rem_5.5rem_1fr] items-center gap-3 px-5 py-2.5"
                >
                  <label
                    htmlFor={`h-${r.date}`}
                    className={`font-[560] ${future ? 'text-muted' : ''}`}
                  >
                    {formatWorkDay(r.date)}
                  </label>
                  <Input
                    id={`h-${r.date}`}
                    inputMode="decimal"
                    placeholder="0"
                    aria-label={`Hours on ${formatWorkDay(r.date)}`}
                    disabled={!editable || future}
                    value={r.hours}
                    onChange={(e) =>
                      setRows((all) =>
                        all.map((x, j) =>
                          j === i ? { ...x, hours: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <Input
                    aria-label={`Note for ${formatWorkDay(r.date)}`}
                    placeholder={future ? '' : 'What you worked on (optional)'}
                    disabled={!editable || future}
                    value={r.note}
                    onChange={(e) =>
                      setRows((all) =>
                        all.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)),
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
        {editable ? (
          <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end">
            {invalid ? (
              <p className="text-sm text-absent sm:mr-auto sm:self-center">
                Hours must be between 0 and 24.
              </p>
            ) : null}
            <Button
              disabled={invalid}
              loading={save.isPending && save.variables === false}
              onClick={() => save.mutate(false)}
            >
              Save draft
            </Button>
            <Button
              variant="primary"
              disabled={invalid || total === 0}
              loading={save.isPending && save.variables === true}
              onClick={() => save.mutate(true)}
            >
              Send for approval
            </Button>
          </div>
        ) : null}
      </Surface>
    </>
  );
};
