import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronRight, ListChecks, Megaphone, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/dialog';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { DayRibbon } from '@/features/attendance/DayRibbon';
import {
  useAttendancePolicy,
  useClockIn,
  useClockOut,
  useMyAttendance,
  useTodayAttendance,
} from '@/features/attendance/hooks';
import { useSession } from '@/features/auth/session';
import { ChecklistCard } from '@/features/hiring/ChecklistPage';
import { CelebrationsCard, SurveysCard } from '@/features/comms/EngagementPages';
import {
  firstName,
  formatLongDay,
  formatNaira,
  formatTime,
  formatWorkDate,
  formatRange,
  greeting,
  lagosNow,
  plural,
  sentence,
} from '@/lib/format';
import type { AttendancePolicy } from '@/lib/types';
import { useMyDeductions, useMyLeaves, useMyNotifications, useMyTasks } from './hooks';

/** Re-render every 30s so the needle and the clock-in state keep up. */
const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

/** How clock-in proves you're at work today, in one sentence. */
const clockInHint = (w: AttendancePolicy, remote: boolean) => {
  if (remote)
    return 'Today is a remote day in your schedule, so clock in from wherever you’re working.';
  const near = `within ${w.offices[0]?.radiusMeters ?? 1000} m of ${w.offices.length > 1 ? 'any StarTech office' : 'the office'}`;
  const kiosk = w.clockIn?.kiosk ? ' You can also scan the code at reception.' : '';
  switch (w.clockIn?.method) {
    case 'network':
      return `Clock-in works on the office Wi-Fi.${kiosk}`;
    case 'location_or_network':
      return `Clock-in works on the office Wi-Fi, or using your location ${near}.${kiosk}`;
    case 'location_and_network':
      return `Clock-in needs the office Wi-Fi and your location ${near}.${kiosk}`;
    default:
      return `Clock-in uses your location. It works ${near}.${kiosk}`;
  }
};

const ClockPanel = () => {
  const now = useNow();
  const today = useTodayAttendance();
  const policy = useAttendancePolicy();
  const mine = useMyAttendance(lagosNow().monthKey);
  const clockIn = useClockIn();
  const clockOut = useClockOut();
  const [confirmOut, setConfirmOut] = useState(false);
  // Arrived from scanning the reception kiosk QR code [3.2]
  const [params, setParams] = useSearchParams();
  const kiosk = params.get('kiosk');
  const clearKiosk = () => {
    const next = new URLSearchParams(params);
    next.delete('kiosk');
    setParams(next, { replace: true });
  };

  const record = mine.data?.attendances.find(
    (a) => a.date.slice(0, 10) === policy.data?.workDate,
  );
  const state = today.data;
  const w = policy.data;

  if (today.isPending || policy.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-12 w-40" />
      </div>
    );
  }
  if (today.isError || policy.isError || !state || !w) {
    return (
      <ErrorNote
        error={today.error ?? policy.error}
        onRetry={() => (today.refetch(), policy.refetch())}
      />
    );
  }

  const onClockIn = (withKiosk?: string) =>
    clockIn.mutate(withKiosk ? { kiosk: withKiosk } : { policy: w }, {
      onSuccess: (r) => {
        if (withKiosk) clearKiosk();
        toast.success(
          r.attendance.status === 'late'
            ? `Clocked in at ${formatTime(r.attendance.clockInTime)}. That's after ${w.times.lateAfter}, so it counts as late.`
            : `Clocked in at ${formatTime(r.attendance.clockInTime)}`,
        );
      },
      onError: (e) => {
        if (withKiosk) clearKiosk();
        toast.error(e.message);
      },
    });
  const onClockOut = () =>
    clockOut.mutate(undefined, {
      onSuccess: (r) => {
        setConfirmOut(false);
        toast.success(
          r.attendance.overtimeMinutes
            ? `Clocked out at ${formatTime(r.attendance.clockOutTime)}. ${r.attendance.overtimeMinutes} minutes of overtime go to your team lead to approve.`
            : `Clocked out at ${formatTime(r.attendance.clockOutTime)}`,
        );
      },
      onError: (e) => toast.error(e.message),
    });

  // One sentence that says where the person stands right now
  let headline: string;
  let detail: string | null = null;
  const day = w.day ?? state.day;
  const remote = day?.kind === 'work' && day.mode === 'remote';
  if (day?.kind === 'holiday' || state.status === 'holiday') {
    headline = `Today is ${day?.holiday?.name ?? 'a public holiday'}. No clock-in needed.`;
  } else if (w.isWeekend || state.status === 'weekend') {
    const weekend = [0, 6].includes(new Date(`${w.workDate}T00:00:00Z`).getUTCDay());
    headline = weekend
      ? "It's the weekend. No clock-in needed."
      : "It's a rest day in your schedule. No clock-in needed.";
  } else if (state.status === 'leave') {
    headline = "You're on approved leave today.";
  } else if (state.status === 'absent') {
    headline = "You've been marked absent today.";
    detail = 'If this is wrong, ask for a correction from your Attendance page.';
  } else if (record?.clockInTime) {
    headline = `Clocked in at ${formatTime(record.clockInTime)}`;
    detail = record.clockOutTime
      ? `Clocked out at ${formatTime(record.clockOutTime)}. ${record.workedHours?.toFixed(1)} hours today.${record.overtimeMinutes ? ` ${record.overtimeMinutes} minutes of overtime ${record.overtimeStatus === 'approved' ? 'approved' : 'waiting for approval'}.` : ''}`
      : record.status === 'late'
        ? `That was after ${w.times.lateAfter}, so it counts as late.`
        : 'On time.';
  } else if (state.canClockIn) {
    const late = now >= new Date(w.window.lateAt);
    headline = late
      ? `Clock in by ${w.times.clockInCloses}`
      : `Clock in by ${w.times.lateAfter} to be on time`;
    detail = late
      ? `It's after ${w.times.lateAfter}, so clocking in now counts as late (${formatNaira(w.penalties.late)} deduction).`
      : null;
  } else if (now < new Date(w.window.opensAt)) {
    headline = `Clock-in opens at ${w.times.clockInOpens}`;
  } else {
    headline = `Clock-in closed at ${w.times.clockInCloses}`;
    detail = `If you're not on leave, you'll be marked absent at ${w.times.absentJobAt}.`;
  }

  return (
    <div className="flex flex-col gap-6">
      {kiosk && state.canClockIn ? (
        <div className="flex flex-col gap-3 rounded-surface border border-adire/30 bg-adire-soft p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 font-[560]">
            <QrCode className="size-5 text-adire" aria-hidden />
            You scanned the reception code.
          </p>
          <Button
            variant="primary"
            loading={clockIn.isPending}
            onClick={() => onClockIn(kiosk)}
          >
            Clock in at reception
          </Button>
        </div>
      ) : kiosk ? (
        <div className="flex items-center justify-between gap-3 rounded-surface border border-line p-4 text-sm">
          <span>
            You scanned the reception code, but there’s nothing to clock in for right now.
          </span>
          <Button size="sm" variant="ghost" onClick={clearKiosk}>
            Dismiss
          </Button>
        </div>
      ) : null}
      {day?.kind !== 'holiday' && !w.isWeekend ? (
        <DayRibbon window={w.window} now={now} clockIn={record?.clockInTime} />
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1" aria-live="polite">
          <p className="text-lg font-bold">{headline}</p>
          {detail ? <p className="text-sm text-muted">{detail}</p> : null}
        </div>
        {state.canClockIn ? (
          <Button
            variant="primary"
            size="lg"
            className="w-full sm:w-auto"
            loading={clockIn.isPending && !kiosk}
            onClick={() => onClockIn()}
          >
            Clock in
          </Button>
        ) : state.canClockOut ? (
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => setConfirmOut(true)}
          >
            Clock out
          </Button>
        ) : null}
      </div>
      {state.canClockIn ? (
        <p className="text-sm text-muted">{clockInHint(w, remote)}</p>
      ) : null}

      <ConfirmDialog
        open={confirmOut}
        onOpenChange={setConfirmOut}
        title="Clock out for today?"
        description="You can only clock out once a day."
        confirmLabel="Clock out"
        loading={clockOut.isPending}
        onConfirm={onClockOut}
      />
    </div>
  );
};

const NeedsYou = () => {
  const tasks = useMyTasks();
  const leaves = useMyLeaves();
  const notes = useMyNotifications();

  const items = useMemo(() => {
    const open = (tasks.data ?? [])
      .filter((t) => t.status !== 'completed')
      .sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'))
      .slice(0, 4);
    const pending = (leaves.data ?? []).filter((l) => l.status === 'pending');
    const unread = (notes.data ?? []).filter((n) => !n.isRead).slice(0, 2);
    return { open, pending, unread };
  }, [tasks.data, leaves.data, notes.data]);

  const loading = tasks.isPending || leaves.isPending || notes.isPending;
  const empty =
    !loading && !items.open.length && !items.pending.length && !items.unread.length;
  const todayKey = lagosNow().dateKey;

  return (
    <Surface aria-labelledby="needs-you">
      <SurfaceHeader id="needs-you" title="Needs you" />
      {loading ? (
        <div className="flex flex-col gap-3 p-5">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      ) : empty ? (
        <EmptyState title="You're all caught up">
          New tasks and announcements will show up here.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {items.unread.map((n) => (
            <li key={n._id}>
              <Link
                to={`/announcements/${n._id}`}
                className="flex items-start gap-3 px-5 py-3.5 hover:bg-surface-2"
              >
                <Megaphone className="mt-0.5 size-4 shrink-0 text-adire" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-[560]">{n.title}</span>
                  <span className="line-clamp-1 text-sm text-muted">{n.message}</span>
                </span>
              </Link>
            </li>
          ))}
          {items.open.map((t) => {
            const overdue = t.dueDate && t.dueDate.slice(0, 10) < todayKey;
            return (
              <li key={t._id}>
                <Link
                  to="/staff/tasks"
                  className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2"
                >
                  <ListChecks className="size-4 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-[560]">{t.title}</span>
                    <span
                      className={overdue ? 'text-sm text-absent' : 'text-sm text-muted'}
                    >
                      {t.dueDate
                        ? `${overdue ? 'Was due' : 'Due'} ${formatWorkDate(t.dueDate)}`
                        : 'No due date'}
                      {t.assignedByName ? `, from ${t.assignedByName}` : ''}
                    </span>
                  </span>
                  <StatusBadge status={t.status} />
                </Link>
              </li>
            );
          })}
          {items.pending.map((l) => (
            <li key={l._id}>
              <Link
                to="/staff/leave"
                className="flex items-center gap-3 px-5 py-3.5 hover:bg-surface-2"
              >
                <CalendarDays className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-[560]">{sentence(l.leaveType)}</span>
                  <span className="text-sm text-muted">
                    {formatRange(l.startDate, l.endDate)}, waiting for HR
                  </span>
                </span>
                <StatusBadge status="pending" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Surface>
  );
};

const ThisMonth = () => {
  const month = lagosNow().monthKey;
  const mine = useMyAttendance(month);
  const deductions = useMyDeductions();

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, leave: 0 };
    for (const a of mine.data?.attendances ?? []) {
      if (a.status in c) c[a.status as keyof typeof c] += 1;
    }
    return c;
  }, [mine.data]);

  const rows: Array<{ label: string; value: number; status: string }> = [
    { label: 'On time', value: counts.present, status: 'present' },
    { label: 'Late', value: counts.late, status: 'late' },
    { label: 'Absent', value: counts.absent, status: 'absent' },
    { label: 'On leave', value: counts.leave, status: 'leave' },
  ];
  const tone: Record<string, string> = {
    present: 'bg-ontime',
    late: 'bg-late',
    absent: 'bg-absent',
    leave: 'bg-leave',
  };
  const total = rows.reduce((s, r) => s + r.value, 0) || 1;

  return (
    <Surface aria-labelledby="this-month">
      <SurfaceHeader
        id="this-month"
        title="This month"
        action={
          <Link
            to="/staff/my-attendance"
            className="inline-flex items-center text-sm text-adire hover:underline"
          >
            History
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        }
      />
      {mine.isPending ? (
        <div className="p-5">
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div className="flex flex-col gap-5 p-5">
          {/* Proportion bar: the month at a glance */}
          <div
            className="flex h-2.5 overflow-hidden rounded-full bg-ink/[0.06]"
            aria-hidden
          >
            {rows.map((r) =>
              r.value ? (
                <div
                  key={r.status}
                  className={tone[r.status]}
                  style={{ width: `${(r.value / total) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
            {rows.map((r) => (
              <div key={r.status} className="flex items-baseline justify-between gap-2">
                <dt className="flex items-center gap-2 text-sm text-muted">
                  <span className={`size-2 rounded-full ${tone[r.status]}`} aria-hidden />
                  {r.label}
                </dt>
                <dd className="text-lg font-[500] tabular">{r.value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex items-baseline justify-between border-t border-line pt-4">
            <span className="text-sm text-muted">Deductions so far</span>
            <span className="font-[560] tabular">
              {deductions.data ? formatNaira(deductions.data.total) : '—'}
            </span>
          </div>
          {deductions.data?.items.length ? (
            <p className="-mt-3 text-sm text-muted">
              {plural(deductions.data.items.length, 'penalty', 'penalties')} from late or
              missed clock-ins.
            </p>
          ) : null}
        </div>
      )}
    </Surface>
  );
};

export const TodayPage = () => {
  const { data: session } = useSession();
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">
          {greeting()}, {firstName(session?.user.name)}
        </h1>
        <p className="text-muted">{formatLongDay(new Date())}</p>
      </header>

      <section aria-label="Clock-in" className="flex flex-col gap-4">
        <ClockPanel />
      </section>

      {/* New starters, leavers, and their managers and buddies [3.6] */}
      <ChecklistCard />
      {/* Open pulse surveys [3.7] */}
      <SurveysCard />

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <NeedsYou />
        <div className="flex flex-col gap-6">
          <ThisMonth />
          {/* Birthdays and work anniversaries [3.7] */}
          <CelebrationsCard />
        </div>
      </div>
    </div>
  );
};
