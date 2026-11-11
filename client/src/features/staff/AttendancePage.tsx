import { useMemo, useState } from 'react';
import { StatusBadge } from '@/components/ui/badge';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { MonthPicker, PageHeader } from '@/components/ui/page';
import { useAttendancePolicy, useMyAttendance } from '@/features/attendance/hooks';
import { formatTime, formatWorkDay, lagosNow } from '@/lib/format';
import type { AttendanceRecord } from '@/lib/types';

const late = (r: AttendanceRecord) => r.status === 'late';

export const AttendancePage = () => {
  const current = lagosNow().monthKey;
  const [month, setMonth] = useState(current);
  const records = useMyAttendance(month);
  const policy = useAttendancePolicy();

  const rows = useMemo(
    () => (records.data?.attendances ?? []).filter((r) => r.status !== 'weekend'),
    [records.data],
  );
  const totals = useMemo(() => {
    const t = { present: 0, late: 0, absent: 0, leave: 0, hours: 0 };
    for (const r of rows) {
      if (r.status in t) t[r.status as 'present'] += 1;
      t.hours += r.workedHours ?? 0;
    }
    return t;
  }, [rows]);

  return (
    <>
      <PageHeader
        title="Attendance"
        description={
          policy.data
            ? `Clock in from ${policy.data.times.clockInOpens}. After ${policy.data.times.lateAfter} counts as late, and clock-in closes at ${policy.data.times.clockInCloses}.`
            : 'Your clock-in history.'
        }
        actions={<MonthPicker value={month} onChange={setMonth} max={current} />}
      />

      <dl className="mb-6 flex flex-wrap gap-x-8 gap-y-3">
        {[
          ['On time', totals.present, 'bg-ontime'],
          ['Late', totals.late, 'bg-late'],
          ['Absent', totals.absent, 'bg-absent'],
          ['On leave', totals.leave, 'bg-leave'],
        ].map(([label, value, dot]) => (
          <div key={label as string} className="flex items-baseline gap-2">
            <dd className="text-2xl font-[500] tabular">{value as number}</dd>
            <dt className="flex items-center gap-1.5 text-muted">
              <span className={`size-2 rounded-full ${dot}`} aria-hidden />
              {(label as string).toLowerCase()}
            </dt>
          </div>
        ))}
        <div className="flex items-baseline gap-2">
          <dd className="text-2xl font-[500] tabular">{totals.hours.toFixed(1)}</dd>
          <dt className="text-muted">hours worked</dt>
        </div>
      </dl>

      <Surface>
        {records.isPending ? (
          <div className="flex flex-col gap-3 p-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        ) : records.isError ? (
          <ErrorNote error={records.error} onRetry={() => records.refetch()} />
        ) : !rows.length ? (
          <EmptyState title="No attendance recorded this month">
            Days appear here once you clock in, or when a day is marked absent or on
            leave.
          </EmptyState>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">Attendance for the month</caption>
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th scope="col" className="px-5 py-2.5 font-[560]">
                  Day
                </th>
                <th scope="col" className="px-5 py-2.5 font-[560]">
                  Status
                </th>
                <th scope="col" className="px-5 py-2.5 text-right font-[560]">
                  In
                </th>
                <th scope="col" className="px-5 py-2.5 text-right font-[560]">
                  Out
                </th>
                <th
                  scope="col"
                  className="hidden px-5 py-2.5 text-right font-[560] sm:table-cell"
                >
                  Hours
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r._id}>
                  <td className="px-5 py-3 font-[560]">{formatWorkDay(r.date)}</td>
                  <td className="px-5 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td
                    className={`px-5 py-3 text-right tabular ${late(r) ? 'text-late' : ''}`}
                  >
                    {r.clockInTime ? formatTime(r.clockInTime) : '—'}
                  </td>
                  <td className="px-5 py-3 text-right tabular">
                    {r.clockOutTime ? formatTime(r.clockOutTime) : '—'}
                  </td>
                  <td className="hidden px-5 py-3 text-right tabular sm:table-cell">
                    {r.workedHours ? r.workedHours.toFixed(1) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Surface>
    </>
  );
};
