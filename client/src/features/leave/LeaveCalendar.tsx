import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import { EmptyState, ErrorNote, Skeleton } from '@/components/ui/misc';
import { formatRange, sentence } from '@/lib/format';
import { useLeaveCalendar } from './hooks';

/**
 * Who's off this month: a row per person, a column per day. Approved leave
 * is filled, pending is outlined, weekends are shaded. Scrolls sideways
 * inside its box on small screens.
 */
export const LeaveCalendar = ({
  month,
  department = '',
}: {
  month: string;
  department?: string;
}) => {
  const cal = useLeaveCalendar(month, department);
  const data = cal.data;
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const weekend = (d: number) =>
    [0, 6].includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay());

  const rows = useMemo(() => {
    const byPerson = new Map<
      string,
      { id: string; name: string; items: NonNullable<typeof data> }
    >();
    for (const l of data ?? []) {
      const row = byPerson.get(l.staff._id) ?? {
        id: l.staff._id,
        name: l.staff.name,
        items: [],
      };
      row.items.push(l);
      byPerson.set(l.staff._id, row);
    }
    return [...byPerson.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  if (cal.isPending) return <Skeleton className="m-5 h-32" />;
  if (cal.isError) return <ErrorNote error={cal.error} onRetry={() => cal.refetch()} />;
  if (!rows.length) {
    return (
      <EmptyState title="No one is off this month">
        Approved and requested leave shows here.
      </EmptyState>
    );
  }

  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return d.getUTCFullYear() === y && d.getUTCMonth() === m - 1 ? d.getUTCDate() : null;
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] border-collapse text-xs">
        <caption className="sr-only">Leave this month</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 bg-surface px-4 py-2 text-left font-[560] text-muted"
            >
              Person
            </th>
            {days.map((d) => (
              <th
                key={d}
                scope="col"
                className={cn(
                  'w-6 py-2 text-center font-normal tabular text-muted',
                  weekend(d) && 'bg-ink/[0.04]',
                )}
              >
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id}>
              <th
                scope="row"
                className="sticky left-0 max-w-40 truncate bg-surface px-4 py-2 text-left text-sm font-[560]"
              >
                {r.name}
              </th>
              {days.map((d) => {
                const hit = r.items.find((l) => {
                  const s =
                    dayOf(l.startDate) ??
                    (new Date(l.startDate) < new Date(Date.UTC(y, m - 1, 1)) ? 1 : 99);
                  const e =
                    dayOf(l.endDate) ??
                    (new Date(l.endDate) > new Date(Date.UTC(y, m, 0)) ? 99 : 0);
                  return d >= s && d <= e;
                });
                const label = hit
                  ? `${r.name}: ${hit.leaveType ? sentence(hit.leaveType) : 'on leave'}, ${formatRange(hit.startDate, hit.endDate)}${hit.status === 'pending' ? ' (requested)' : ''}`
                  : undefined;
                return (
                  <td key={d} className={cn('h-8 p-0.5', weekend(d) && 'bg-ink/[0.04]')}>
                    {hit ? (
                      <span
                        title={label}
                        aria-label={label}
                        className={cn(
                          'block h-full rounded-[4px]',
                          hit.status === 'approved'
                            ? 'bg-leave'
                            : 'border border-dashed border-leave bg-leave-soft',
                        )}
                      />
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="flex gap-4 px-4 py-3 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-[3px] bg-leave" aria-hidden />{' '}
          Approved
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="inline-block size-3 rounded-[3px] border border-dashed border-leave bg-leave-soft"
            aria-hidden
          />
          Requested
        </span>
      </p>
    </div>
  );
};
