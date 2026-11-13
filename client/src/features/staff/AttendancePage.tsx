import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { MonthPicker, PageHeader } from '@/components/ui/page';
import { useAttendancePolicy, useMyAttendance } from '@/features/attendance/hooks';
import { formatTime, formatWorkDate, formatWorkDay, lagosNow } from '@/lib/format';
import type { AttendanceRecord } from '@/lib/types';
import {
  formatMinutes,
  timeKeys,
  useHolidays,
  useMyCorrections,
} from '@/features/time/hooks';

const late = (r: AttendanceRecord) => r.status === 'late';

/** Lagos HH:MM of an instant, for prefilling the form */
const hhmm = (iso?: string) => (iso ? formatTime(iso) : '');

const correctionSchema = z
  .object({
    date: z.string().min(1, 'Choose the day'),
    clockIn: z.string(),
    clockOut: z.string(),
    reason: z.string().trim().min(5, 'Say what happened (at least a few words)').max(500),
  })
  .refine((v) => v.clockIn || v.clockOut, {
    message: 'Give the time to fix',
    path: ['clockIn'],
  })
  .refine((v) => !v.clockIn || !v.clockOut || v.clockOut > v.clockIn, {
    message: 'Clock-out must be after clock-in',
    path: ['clockOut'],
  });
type CorrectionValues = z.infer<typeof correctionSchema>;

const CorrectionDialog = ({
  day,
  open,
  onOpenChange,
}: {
  day: AttendanceRecord | { date: string } | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const today = lagosNow().dateKey;
  const form = useForm<CorrectionValues>({ resolver: zodResolver(correctionSchema) });
  useEffect(() => {
    if (!open) return;
    const r = day as AttendanceRecord | null;
    form.reset({
      date: day?.date.slice(0, 10) ?? today,
      clockIn: hhmm(r?.clockInTime),
      clockOut: r?.autoClockedOut ? '' : hhmm(r?.clockOutTime),
      reason: '',
    });
  }, [open, day, today, form]);

  const send = useMutation({
    mutationFn: (v: CorrectionValues) =>
      api.post('/attendance/corrections', {
        date: v.date,
        clockIn: v.clockIn || undefined,
        clockOut: v.clockOut || undefined,
        reason: v.reason,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: timeKeys.myCorrections });
      toast.success('Sent to your team lead. The day changes once they approve it.');
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Fix a day"
        description="For a missed or wrong clock-in or clock-out. Your team lead or HR approves it, and any penalty is adjusted."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="correction-form"
            loading={send.isPending}
          >
            Send for approval
          </Button>
        }
      >
        <form
          id="correction-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => send.mutate(v))}
        >
          <Field label="Day" error={errors.date?.message}>
            {(p) => <Input {...p} type="date" max={today} {...form.register('date')} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Arrived at" hint="Lagos time" error={errors.clockIn?.message}>
              {(p) => <Input {...p} type="time" {...form.register('clockIn')} />}
            </Field>
            <Field label="Left at" error={errors.clockOut?.message}>
              {(p) => <Input {...p} type="time" {...form.register('clockOut')} />}
            </Field>
          </div>
          <Field label="What happened" error={errors.reason?.message}>
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                placeholder="For example: my phone died at the gate, so I couldn’t clock in."
                {...form.register('reason')}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** Small markers for how a day was recorded. */
const DayMarkers = ({ r }: { r: AttendanceRecord }) => (
  <>
    {r.mode === 'remote' ? <Badge>Remote</Badge> : null}
    {r.mode === 'kiosk' ? <Badge>Reception</Badge> : null}
    {r.autoClockedOut ? <Badge tone="late">No clock-out</Badge> : null}
    {r.overtimeMinutes ? (
      <Badge
        tone={
          r.overtimeStatus === 'approved'
            ? 'ontime'
            : r.overtimeStatus === 'rejected'
              ? 'neutral'
              : 'adire'
        }
      >
        Overtime {formatMinutes(r.overtimeMinutes)}
        {r.overtimeStatus === 'pending'
          ? ', waiting'
          : r.overtimeStatus === 'rejected'
            ? ', not approved'
            : ''}
      </Badge>
    ) : null}
    {r.corrected ? <Badge>Corrected</Badge> : null}
  </>
);

export const AttendancePage = () => {
  const qc = useQueryClient();
  const current = lagosNow().monthKey;
  const [month, setMonth] = useState(current);
  const records = useMyAttendance(month);
  const policy = useAttendancePolicy();
  const corrections = useMyCorrections();
  const year = Number(month.slice(0, 4));
  const holidays = useHolidays(year);
  const [fixing, setFixing] = useState<AttendanceRecord | { date: string } | null>(null);
  const [fixOpen, setFixOpen] = useState(false);

  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`/attendance/corrections/${id}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: timeKeys.myCorrections });
      toast.success('Request cancelled');
    },
    onError: (e) => toast.error(e.message),
  });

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
  const pendingDates = new Set(
    (corrections.data ?? [])
      .filter((c) => c.status === 'pending')
      .map((c) => c.date.slice(0, 10)),
  );
  const fixable = (r: AttendanceRecord) =>
    ['present', 'late', 'absent', 'pending'].includes(r.status) &&
    !pendingDates.has(r.date.slice(0, 10));
  const day = policy.data?.day;

  return (
    <>
      <PageHeader
        title="Attendance"
        description={
          policy.data
            ? `${day && day.schedule !== 'Standard hours' ? `Your schedule: ${day.schedule}. ` : ''}Clock in from ${policy.data.times.clockInOpens}. After ${policy.data.times.lateAfter} counts as late, and clock-in closes at ${policy.data.times.clockInCloses}.`
            : 'Your clock-in history.'
        }
        actions={
          <>
            <Button
              onClick={() => {
                setFixing(null);
                setFixOpen(true);
              }}
            >
              Fix a day
            </Button>
            <MonthPicker value={month} onChange={setMonth} max={current} />
          </>
        }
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

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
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
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li
                  key={r._id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3"
                >
                  <span className="flex-1 font-[560] sm:w-28 sm:flex-none">
                    {formatWorkDay(r.date)}
                  </span>
                  {/* Phones: date, times and Fix on one line, badges below */}
                  <span className="order-last flex basis-full flex-wrap items-center gap-1.5 sm:order-none sm:basis-0 sm:flex-1">
                    <StatusBadge status={r.status} />
                    <DayMarkers r={r} />
                  </span>
                  <span className="flex items-center gap-4 text-sm tabular">
                    <span className={late(r) ? 'text-late' : ''}>
                      {r.clockInTime ? formatTime(r.clockInTime) : '—'}
                    </span>
                    <span>{r.clockOutTime ? formatTime(r.clockOutTime) : '—'}</span>
                    <span className="hidden w-10 text-right text-muted sm:inline">
                      {r.workedHours ? r.workedHours.toFixed(1) : ''}
                    </span>
                  </span>
                  {fixable(r) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Fix ${formatWorkDay(r.date)}`}
                      onClick={() => {
                        setFixing(r);
                        setFixOpen(true);
                      }}
                    >
                      Fix
                    </Button>
                  ) : (
                    <span className="w-[2.6rem]" aria-hidden />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Surface>

        <div className="flex flex-col gap-6">
          <Surface aria-labelledby="fixes">
            <SurfaceHeader id="fixes" title="Your fix requests" />
            {corrections.isPending ? (
              <Skeleton className="m-5 h-12" />
            ) : corrections.isError ? (
              <ErrorNote
                error={corrections.error}
                onRetry={() => corrections.refetch()}
              />
            ) : corrections.data.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted">
                None yet. If a day is wrong, use Fix on that day.
              </p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {corrections.data.slice(0, 8).map((c) => (
                  <li key={c._id} className="flex flex-col gap-1 px-5 py-3">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-[560]">{formatWorkDay(c.date)}</span>
                      <StatusBadge status={c.status} />
                    </span>
                    <span className="text-muted">
                      {[c.clockIn && `In ${c.clockIn}`, c.clockOut && `out ${c.clockOut}`]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    {c.reviewNote ? <span>“{c.reviewNote}”</span> : null}
                    {c.status === 'pending' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="self-start px-0"
                        loading={cancel.isPending && cancel.variables === c._id}
                        onClick={() => cancel.mutate(c._id)}
                      >
                        Cancel request
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Surface>

          <Surface aria-labelledby="holidays">
            <SurfaceHeader id="holidays" title={`Holidays in ${year}`} />
            {holidays.isPending ? (
              <Skeleton className="m-5 h-12" />
            ) : holidays.isError ? (
              <ErrorNote error={holidays.error} onRetry={() => holidays.refetch()} />
            ) : holidays.data.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted">HR hasn’t added any yet.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {holidays.data.map((h) => (
                  <li
                    key={h._id}
                    className={`flex justify-between gap-3 px-5 py-2.5 ${h.date.slice(0, 10) < lagosNow().dateKey ? 'text-muted' : ''}`}
                  >
                    <span>{h.name}</span>
                    <span className="shrink-0 tabular">{formatWorkDate(h.date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </div>
      </div>
      <CorrectionDialog day={fixing} open={fixOpen} onOpenChange={setFixOpen} />
    </>
  );
};
