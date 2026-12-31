import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronRight, Inbox, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import {
  Avatar,
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { StatusBadge } from '@/components/ui/badge';
import { DayRibbon, type Arrival } from '@/features/attendance/DayRibbon';
import { useAttendancePolicy, useDayAttendance } from '@/features/attendance/hooks';
import { can, useSession } from '@/features/auth/session';
import {
  daysBetween,
  formatLongDay,
  formatMonthKey,
  formatRange,
  formatWhen,
  lagosNow,
  plural,
} from '@/lib/format';
import type { Leave, PageMeta, Payroll, Staff, Ticket } from '@/lib/types';

const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

const previousMonthKey = () => {
  const [y, m] = lagosNow().monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const nameOf = (ref: unknown) =>
  typeof ref === 'object' && ref && 'name' in ref
    ? String((ref as { name: string }).name)
    : 'Unknown';

const TodayAtWork = () => {
  const { data: session } = useSession();
  const now = useNow();
  const policy = useAttendancePolicy();
  const date = policy.data?.workDate ?? lagosNow().dateKey;
  const canSee = can(session, 'attendance:read');
  const day = useDayAttendance(date, canSee);
  const staff = useQuery({
    queryKey: ['admin', 'staff', 'all'],
    queryFn: async () =>
      (await api.get<{ staff: Staff[] }>('/admin/get-all-staff')).staff,
    enabled: can(session, 'staff:read'),
  });

  const { arrivals, late, notIn, onLeave } = useMemo(() => {
    const records = day.data?.attendances ?? [];
    const byStaff = new Map(
      records.map((r) => [
        typeof r.staff === 'object' && r.staff ? r.staff._id : String(r.staff),
        r,
      ]),
    );
    const arrivals: Arrival[] = records
      .filter((r) => r.clockInTime)
      .map((r) => ({
        at: r.clockInTime!,
        status: r.status === 'late' ? 'late' : 'present',
      }));
    const everyone = (staff.data ?? []).filter((s) => s.role !== 'admin');
    const notIn = everyone.filter((s) => {
      const r = byStaff.get(s._id);
      return !r || (!r.clockInTime && r.status !== 'leave');
    });
    const onLeave = records.filter((r) => r.status === 'leave').length;
    return {
      arrivals,
      late: arrivals.filter((a) => a.status === 'late').length,
      notIn,
      onLeave,
    };
  }, [day.data, staff.data]);

  if (!canSee) return null;
  const total = staff.data?.filter((s) => s.role !== 'admin').length;

  return (
    <section aria-labelledby="today-at-work" className="flex flex-col gap-5">
      <h2 id="today-at-work" className="sr-only">
        Today at work
      </h2>
      {policy.isPending || day.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : policy.isError || day.isError ? (
        <ErrorNote
          error={policy.error ?? day.error}
          onRetry={() => (policy.refetch(), day.refetch())}
        />
      ) : policy.data.isWeekend ? (
        <p className="text-lg font-bold">
          It's the weekend. Attendance isn't tracked today.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Counts read as a sentence-like row above the ribbon */}
          <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <div className="flex items-baseline gap-2">
              <dd className="text-3xl font-medium tabular">
                {arrivals.length}
                {total ? <span className="text-lg text-muted"> of {total}</span> : null}
              </dd>
              <dt className="text-muted">in</dt>
            </div>
            <div className="flex items-baseline gap-2">
              <dd className="text-3xl font-medium tabular">{late}</dd>
              <dt className="flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-full bg-late" aria-hidden />
                late
              </dt>
            </div>
            <div className="flex items-baseline gap-2">
              <dd className="text-3xl font-medium tabular">{onLeave}</dd>
              <dt className="flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-full bg-leave" aria-hidden />
                on leave
              </dt>
            </div>
          </dl>
          <DayRibbon window={policy.data.window} now={now} arrivals={arrivals} />
        </div>
      )}

      {staff.data && day.data && policy.data && !policy.data.isWeekend && notIn.length ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">
            {now < new Date(policy.data.window.closesAt)
              ? `Not in yet (${notIn.length}). Clock-in closes at ${policy.data.times.clockInCloses}.`
              : now < new Date(policy.data.window.absentAt)
                ? `${plural(notIn.length, 'person', 'people')} will be marked absent at ${policy.data.times.absentJobAt} unless they're on leave.`
                : `Not in today (${notIn.length})`}
          </p>
          <ul className="flex flex-wrap gap-2">
            {notIn.slice(0, 12).map((s) => (
              <li key={s._id}>
                <Link
                  to={`/admin/staff/${s._id}`}
                  className="flex h-8 items-center gap-2 rounded-full border border-line bg-surface pl-1 pr-3 text-sm hover:border-muted/50"
                >
                  <Avatar name={s.name} size={24} />
                  {s.name}
                </Link>
              </li>
            ))}
            {notIn.length > 12 ? (
              <li className="flex h-8 items-center px-2 text-sm text-muted">
                and {notIn.length - 12} more
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </section>
  );
};

const NeedsDecision = () => {
  const { data: session } = useSession();
  const prev = previousMonthKey();
  const leaves = useQuery({
    queryKey: ['admin', 'leave', 'pending'],
    queryFn: () =>
      api.get<{ leaves: Leave[]; meta: PageMeta }>('/leave/all', {
        status: 'pending',
        page: 1,
        limit: 5,
      }),
    enabled: can(session, 'leave:approve'),
  });
  const tickets = useQuery({
    queryKey: ['admin', 'tickets', 'open'],
    queryFn: () =>
      api.get<{ tickets: Ticket[]; meta: PageMeta }>('/tickets', {
        status: 'open',
        page: 1,
        limit: 3,
      }),
    enabled: can(session, 'tickets:manage'),
  });
  const payroll = useQuery({
    queryKey: ['admin', 'payroll', prev],
    queryFn: async () => {
      const [all, pending, staff] = await Promise.all([
        api.get<{ meta: PageMeta }>('/payroll/all', { month: prev, page: 1, limit: 1 }),
        api.get<{ meta: PageMeta; payrolls: Payroll[] }>('/payroll/all', {
          month: prev,
          status: 'pending',
          page: 1,
          limit: 1,
        }),
        api.get<{ meta: PageMeta }>('/admin/get-all-staff', { page: 1, limit: 1 }),
      ]);
      return {
        generated: all.meta.total,
        unpaid: pending.meta.total,
        staff: staff.meta.total,
      };
    },
    enabled: can(session, 'payroll:read'),
  });

  const loading = leaves.isLoading || tickets.isLoading || payroll.isLoading;
  const missing = payroll.data
    ? Math.max(0, payroll.data.staff - payroll.data.generated)
    : 0;
  const nothing =
    !loading &&
    !leaves.data?.meta.total &&
    !tickets.data?.meta.total &&
    !missing &&
    !payroll.data?.unpaid;

  return (
    <Surface aria-labelledby="needs-decision">
      <SurfaceHeader id="needs-decision" title="Needs a decision" />
      {loading ? (
        <div className="flex flex-col gap-3 p-5">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      ) : nothing ? (
        <EmptyState title="Nothing waiting on you">
          Leave requests, payroll and help desk tickets that need action appear here.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {payroll.data && (missing || payroll.data.unpaid) ? (
            <li>
              <Link
                to="/admin/payroll"
                className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2"
              >
                <Wallet className="size-4 shrink-0 text-adire" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-[560]">{formatMonthKey(prev)} payroll</span>
                  <span className="text-sm text-muted">
                    {missing
                      ? `Not generated for ${plural(missing, 'person', 'people')}. `
                      : ''}
                    {payroll.data.unpaid
                      ? `${payroll.data.unpaid} generated but not paid.`
                      : ''}
                  </span>
                </span>
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </Link>
            </li>
          ) : null}
          {leaves.data?.leaves.map((l) => (
            <li key={l._id}>
              <Link
                to={`/admin/leaves?focus=${l._id}`}
                className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2"
              >
                <CalendarDays className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-[560]">
                    {nameOf(l.staff)}, <span className="font-normal">{l.leaveType}</span>
                  </span>
                  <span className="text-sm text-muted">
                    {formatRange(l.startDate, l.endDate)} (
                    {plural(daysBetween(l.startDate, l.endDate), 'day')})
                  </span>
                </span>
                <StatusBadge status="pending" />
              </Link>
            </li>
          ))}
          {leaves.data && leaves.data.meta.total > leaves.data.leaves.length ? (
            <li>
              <Link
                to="/admin/leaves"
                className="block px-5 py-3 text-sm text-adire hover:underline"
              >
                See all {leaves.data.meta.total} leave requests
              </Link>
            </li>
          ) : null}
          {tickets.data?.tickets.map((t) => (
            <li key={t._id}>
              <Link
                to={`/admin/manage-tickets?open=${t._id}`}
                className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2"
              >
                <Inbox className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-[560]">{t.title}</span>
                  <span className="text-sm text-muted">
                    From {nameOf(t.createdBy)}, {formatWhen(t.createdAt)}
                  </span>
                </span>
                <StatusBadge status="open" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Surface>
  );
};

export const OverviewPage = () => (
  <div className="flex flex-col gap-8">
    <header className="flex flex-col gap-1">
      <h1 className="text-2xl font-bold">Today at StarTech</h1>
      <p className="text-muted">{formatLongDay(new Date())}</p>
    </header>
    <TodayAtWork />
    <NeedsDecision />
  </div>
);
