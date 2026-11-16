import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { PageHeader, Tab, Tabs, TabsContent, TabsList } from '@/components/ui/page';
import { formatWhen, formatWorkDate, lagosNow, plural } from '@/lib/format';
import type { Holiday, Kiosk, WorkSchedule } from '@/lib/types';
import { useDepartments, useStaffOptions } from '@/features/admin/hooks';
import { Approvals } from './ApprovalsPage';
import {
  describeWeek,
  timeKeys,
  useApprovalCounts,
  useHolidays,
  useKiosks,
  useSchedules,
  WEEKDAY_NAMES,
} from './hooks';

// ===================== schedules =====================

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const scheduleSchema = z
  .object({
    name: z.string().trim().min(1, 'Give it a name').max(80),
    clockInOpens: hhmm,
    lateAfter: hhmm,
    clockInCloses: hhmm,
    absentJobAt: hhmm,
    endsAt: hhmm,
    week: z.array(z.enum(['office', 'remote', 'off'])).length(7),
  })
  .superRefine((v, ctx) => {
    const [o, l, c, a, e] = [
      v.clockInOpens,
      v.lateAfter,
      v.clockInCloses,
      v.absentJobAt,
      v.endsAt,
    ].map(toMin);
    if (!(o < l))
      ctx.addIssue({
        code: 'custom',
        path: ['lateAfter'],
        message: 'Must be after clock-in opens',
      });
    if (!(l <= c))
      ctx.addIssue({
        code: 'custom',
        path: ['clockInCloses'],
        message: 'Must be at or after the late time',
      });
    if (!(c <= a))
      ctx.addIssue({
        code: 'custom',
        path: ['absentJobAt'],
        message: 'Must be at or after clock-in closes',
      });
    if (!(e > c))
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'Must be after clock-in closes',
      });
    if (v.week.every((d) => d === 'off'))
      ctx.addIssue({
        code: 'custom',
        path: ['week'],
        message: 'Choose at least one working day',
      });
  });
type ScheduleValues = z.infer<typeof scheduleSchema>;

const ScheduleDialog = ({
  schedule,
  open,
  onOpenChange,
}: {
  schedule: WorkSchedule | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const form = useForm<ScheduleValues>({ resolver: zodResolver(scheduleSchema) });
  useEffect(() => {
    if (!open) return;
    form.reset(
      schedule ?? {
        name: '',
        clockInOpens: '08:30',
        lateAfter: '09:15',
        clockInCloses: '09:30',
        absentJobAt: '10:00',
        endsAt: '17:00',
        week: ['off', 'office', 'office', 'office', 'office', 'office', 'off'],
      },
    );
  }, [open, schedule, form]);
  const save = useMutation({
    mutationFn: (v: ScheduleValues) =>
      schedule
        ? api.put(`/attendance/schedules/${schedule._id}`, v)
        : api.post('/attendance/schedules', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: timeKeys.schedules });
      toast.success(
        schedule
          ? 'Schedule saved. It applies from the next clock-in.'
          : 'Schedule added',
      );
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;
  const times: Array<[keyof ScheduleValues, string]> = [
    ['clockInOpens', 'Clock-in opens'],
    ['lateAfter', 'Late after'],
    ['clockInCloses', 'Clock-in closes'],
    ['absentJobAt', 'Marked absent at'],
    ['endsAt', 'Day ends'],
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        title={schedule ? `Edit ${schedule.name}` : 'Add a schedule'}
        description="Times are Lagos time. Day shifts only: everything happens on the same day."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="schedule-form"
            loading={save.isPending}
          >
            {schedule ? 'Save schedule' : 'Add schedule'}
          </Button>
        }
      >
        <form
          id="schedule-form"
          className="flex flex-col gap-5"
          noValidate
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
        >
          <Field label="Name" error={errors.name?.message}>
            {(p) => (
              <Input
                {...p}
                placeholder="e.g. Customer support shift"
                {...form.register('name')}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {times.map(([k, label]) => (
              <Field
                key={k}
                label={label}
                error={(errors[k] as { message?: string } | undefined)?.message}
              >
                {(p) => <Input {...p} type="time" {...form.register(k)} />}
              </Field>
            ))}
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-[560]">Working days</legend>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              {[1, 2, 3, 4, 5, 6, 0].map((i) => (
                <Field key={i} label={WEEKDAY_NAMES[i]}>
                  {(p) => (
                    <Select {...p} {...form.register(`week.${i}` as const)}>
                      <option value="office">Office</option>
                      <option value="remote">Remote</option>
                      <option value="off">Off</option>
                    </Select>
                  )}
                </Field>
              ))}
            </div>
            {errors.week ? (
              <p className="text-sm text-absent">
                {errors.week.message ?? errors.week.root?.message}
              </p>
            ) : null}
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const scheduleOptions = (schedules: WorkSchedule[]) => (
  <>
    <option value="">Standard hours</option>
    {schedules.map((s) => (
      <option key={s._id} value={s._id}>
        {s.name}
      </option>
    ))}
  </>
);

const Schedules = () => {
  const qc = useQueryClient();
  const list = useSchedules();
  const depts = useDepartments();
  const people = useStaffOptions();
  const [editing, setEditing] = useState<WorkSchedule | null>(null);
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<WorkSchedule | null>(null);
  const [person, setPerson] = useState('');
  const [personSchedule, setPersonSchedule] = useState('');

  const refresh = () => {
    qc.invalidateQueries({ queryKey: timeKeys.schedules });
    qc.invalidateQueries({ queryKey: ['admin'] });
  };
  const assign = useMutation({
    mutationFn: (b: {
      target: 'staff' | 'department';
      id: string;
      scheduleId: string | null;
    }) => api.put<{ message: string }>('/attendance/schedules/assign', b),
    onSuccess: (r) => {
      refresh();
      toast.success(r.message);
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (s: WorkSchedule) => api.post(`/attendance/schedules/${s._id}/archive`),
    onSuccess: () => {
      refresh();
      setRemoving(null);
      toast.success('Schedule removed');
    },
    onError: (e) => toast.error(e.message),
  });

  if (list.isPending) return <Skeleton className="h-60 w-full" />;
  if (list.isError)
    return <ErrorNote error={list.error} onRetry={() => list.refetch()} />;
  const { default: std, schedules } = list.data;
  const byId = new Map(schedules.map((s) => [s._id, s]));
  const withOwn = (people.data ?? []).filter((p) => p.schedule);

  return (
    <div className="flex flex-col gap-6">
      <Surface aria-labelledby="schedules">
        <SurfaceHeader
          id="schedules"
          title="Schedules"
          action={
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setEditing(null);
                setOpen(true);
              }}
            >
              <Plus />
              Add schedule
            </Button>
          }
        >
          Everyone follows Standard hours unless their department or they have a schedule.
        </SurfaceHeader>
        <ul className="divide-y divide-line">
          <li className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
            <div className="flex flex-col gap-1">
              <p className="font-[560]">Standard hours</p>
              <p className="text-sm text-muted">
                {std.clockInOpens} to {std.endsAt}, late after {std.lateAfter}.{' '}
                {describeWeek(std.week)}.
              </p>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link to="/admin/settings">Change in settings</Link>
            </Button>
          </li>
          {schedules.map((s) => (
            <li
              key={s._id}
              className="flex flex-wrap items-start justify-between gap-3 px-5 py-4"
            >
              <div className="flex flex-col gap-1">
                <p className="font-[560]">{s.name}</p>
                <p className="text-sm text-muted">
                  {s.clockInOpens} to {s.endsAt}, late after {s.lateAfter}.{' '}
                  {describeWeek(s.week)}.
                </p>
                <p className="text-sm">
                  {[
                    s.departments.length
                      ? `Departments: ${s.departments.join(', ')}`
                      : null,
                    s.people ? `${plural(s.people, 'person', 'people')} directly` : null,
                  ]
                    .filter(Boolean)
                    .join('. ') || <span className="text-muted">Not used yet</span>}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setEditing(s);
                    setOpen(true);
                  }}
                >
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(s)}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Surface>

      <div className="grid gap-6 lg:grid-cols-2">
        <Surface aria-labelledby="by-dept">
          <SurfaceHeader id="by-dept" title="By department" />
          {depts.isPending ? (
            <Skeleton className="m-5 h-20" />
          ) : (
            <ul className="divide-y divide-line">
              {(depts.data ?? []).map((d) => (
                <li
                  key={d._id}
                  className="flex items-center justify-between gap-3 px-5 py-2.5"
                >
                  <label htmlFor={`dept-${d._id}`} className="font-[560]">
                    {d.name}
                  </label>
                  <Select
                    id={`dept-${d._id}`}
                    className="w-56"
                    value={d.schedule ?? ''}
                    disabled={assign.isPending}
                    onChange={(e) =>
                      assign.mutate({
                        target: 'department',
                        id: d._id,
                        scheduleId: e.target.value || null,
                      })
                    }
                  >
                    {scheduleOptions(schedules)}
                  </Select>
                </li>
              ))}
            </ul>
          )}
        </Surface>
        <Surface aria-labelledby="by-person">
          <SurfaceHeader id="by-person" title="For one person">
            Overrides their department’s schedule.
          </SurfaceHeader>
          <div className="flex flex-wrap items-end gap-2 p-5">
            <Field label="Person" className="min-w-48 flex-1">
              {(p) => (
                <Select {...p} value={person} onChange={(e) => setPerson(e.target.value)}>
                  <option value="">Choose someone</option>
                  {(people.data ?? []).map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Schedule" className="min-w-40">
              {(p) => (
                <Select
                  {...p}
                  value={personSchedule}
                  onChange={(e) => setPersonSchedule(e.target.value)}
                >
                  <option value="">Department’s (or standard)</option>
                  {schedules.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button
              disabled={!person}
              loading={assign.isPending}
              onClick={() =>
                assign.mutate({
                  target: 'staff',
                  id: person,
                  scheduleId: personSchedule || null,
                })
              }
            >
              Assign
            </Button>
          </div>
          {withOwn.length ? (
            <ul className="divide-y divide-line border-t border-line text-sm">
              {withOwn.map((p) => (
                <li
                  key={p._id}
                  className="flex items-center justify-between gap-3 px-5 py-2.5"
                >
                  <span>
                    {p.name}{' '}
                    <span className="text-muted">
                      on {byId.get(p.schedule!)?.name ?? 'a removed schedule'}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      assign.mutate({ target: 'staff', id: p._id, scheduleId: null })
                    }
                  >
                    Use department’s
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </Surface>
      </div>

      <ScheduleDialog schedule={editing} open={open} onOpenChange={setOpen} />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name}?`}
        description="Only possible when no one uses it. Past attendance isn’t affected."
        confirmLabel="Remove schedule"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
};

// ===================== holidays =====================

const Holidays = () => {
  const qc = useQueryClient();
  const thisYear = Number(lagosNow().dateKey.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const list = useHolidays(year);
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<Holiday | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['time', 'holidays'] });

  const add = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>('/attendance/holidays', { date, name: name.trim() }),
    onSuccess: (r) => {
      refresh();
      setDate('');
      setName('');
      toast.success(r.message);
    },
    onError: (e) => toast.error(e.message),
  });
  const seed = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>('/attendance/holidays/seed', { year }),
    onSuccess: (r) => {
      refresh();
      toast.success(r.message, { duration: 8000 });
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (h: Holiday) => api.delete(`/attendance/holidays/${h._id}`),
    onSuccess: () => {
      refresh();
      setRemoving(null);
      toast.success('Holiday removed');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <Surface aria-labelledby="holiday-list">
        <SurfaceHeader
          id="holiday-list"
          title={`Holidays in ${year}`}
          action={
            <Select
              aria-label="Year"
              className="w-28"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          }
        >
          No clock-in, absence or penalty on these days, for everyone.
        </SurfaceHeader>
        {list.isPending ? (
          <Skeleton className="m-5 h-24" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState
            title={`No holidays for ${year} yet`}
            action={
              <Button
                variant="primary"
                loading={seed.isPending}
                onClick={() => seed.mutate()}
              >
                Add Nigeria’s public holidays
              </Button>
            }
          >
            Adds New Year’s Day, Good Friday, Easter Monday, Workers’ Day, Democracy Day,
            Independence Day, Christmas and Boxing Day. Add Eid and Mawlid once the
            government announces the dates.
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {list.data.map((h) => (
                <li
                  key={h._id}
                  className="flex items-center justify-between gap-3 px-5 py-2.5"
                >
                  <span className="flex flex-col">
                    <span className="font-[560]">{h.name}</span>
                    <span className="text-sm text-muted">{formatWorkDate(h.date)}</span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(h)}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <div className="border-t border-line px-5 py-3">
              <Button
                size="sm"
                variant="ghost"
                loading={seed.isPending}
                onClick={() => seed.mutate()}
              >
                Add any missing fixed holidays
              </Button>
            </div>
          </>
        )}
      </Surface>
      <Surface aria-labelledby="add-holiday">
        <SurfaceHeader id="add-holiday" title="Add a holiday">
          For Eid, Mawlid, a replacement Monday or a company day off. Adding a past day
          clears its absences and penalties.
        </SurfaceHeader>
        <form
          className="flex flex-col gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field label="Date">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </Field>
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                value={name}
                placeholder="e.g. Eid al-Fitr"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            variant="primary"
            disabled={!date || !name.trim()}
            loading={add.isPending}
          >
            Add holiday
          </Button>
        </form>
      </Surface>
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name}?`}
        description="It becomes a normal working day. Absences already cleared for it stay cleared."
        confirmLabel="Remove holiday"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
};

// ===================== kiosks =====================

const Kiosks = () => {
  const qc = useQueryClient();
  const list = useKiosks();
  const [name, setName] = useState('Reception');
  const [link, setLink] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<Kiosk | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: timeKeys.kiosks });
  const create = useMutation({
    mutationFn: () =>
      api.post<{ token: string }>('/attendance/kiosks', { name: name.trim() }),
    onSuccess: (r) => {
      refresh();
      setLink(`${window.location.origin}/kiosk#token=${r.token}`);
    },
    onError: (e) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: (k: Kiosk) => api.post(`/attendance/kiosks/${k._id}/revoke`),
    onSuccess: () => {
      refresh();
      setRevoking(null);
      toast.success('Kiosk switched off. Its codes stop working now.');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <Surface aria-labelledby="kiosk-list">
        <SurfaceHeader id="kiosk-list" title="Reception kiosks">
          A tablet at reception shows a QR code that changes every 30 seconds. Scanning it
          with a phone clocks that person in as at the office, without location. It works
          with any clock-in method.
        </SurfaceHeader>
        {list.isPending ? (
          <Skeleton className="m-5 h-20" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState title="No kiosks yet">
            Add one, then open its link on the reception tablet.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((k) => (
              <li
                key={k._id}
                className="flex items-center justify-between gap-3 px-5 py-3"
              >
                <span className="flex flex-col">
                  <span className="font-[560]">{k.name}</span>
                  <span className="text-sm text-muted">
                    {k.lastSeenAt
                      ? `Last on screen ${formatWhen(k.lastSeenAt)}`
                      : 'Not opened yet'}
                  </span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => setRevoking(k)}>
                  Switch off
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Surface>
      <Surface aria-labelledby="add-kiosk">
        <SurfaceHeader id="add-kiosk" title="Add a kiosk" />
        {link ? (
          <div className="flex flex-col gap-3 p-5">
            <p className="text-sm">
              Open this link on the reception tablet and leave it on screen.{' '}
              <strong>It’s shown only once</strong>; anyone with it can show the code, so
              don’t share it.
            </p>
            <Input
              readOnly
              value={link}
              aria-label="Kiosk link"
              onFocus={(e) => e.target.select()}
            />
            <div className="flex gap-2">
              <Button
                onClick={() =>
                  navigator.clipboard.writeText(link).then(
                    () => toast.success('Link copied'),
                    () => toast.error('Copy failed. Select the link and copy it.'),
                  )
                }
              >
                <Copy />
                Copy link
              </Button>
              <Button variant="ghost" onClick={() => setLink(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <Field label="Name" hint="Where the tablet is, e.g. Reception, Lokoja office">
              {(p) => (
                <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />
              )}
            </Field>
            <Button
              type="submit"
              variant="primary"
              disabled={!name.trim()}
              loading={create.isPending}
            >
              Add kiosk
            </Button>
          </form>
        )}
      </Surface>
      <ConfirmDialog
        open={Boolean(revoking)}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Switch off ${revoking?.name}?`}
        description="Its screen stops showing codes, and codes already shown stop working."
        confirmLabel="Switch off kiosk"
        danger
        loading={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking)}
      />
    </div>
  );
};

// ===================== page =====================

export const TimeAdminPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'approvals';
  const counts = useApprovalCounts();
  const waiting =
    (counts.data?.corrections ?? 0) +
    (counts.data?.overtime ?? 0) +
    (counts.data?.timesheets ?? 0);
  return (
    <>
      <PageHeader
        title="Working time"
        description="Approvals, schedules, public holidays and reception kiosks."
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = new URLSearchParams(params);
          if (v === 'approvals') next.delete('tab');
          else next.set('tab', v);
          setParams(next, { replace: true });
        }}
      >
        <TabsList>
          <Tab value="approvals">
            Approvals {waiting ? <Badge tone="late">{waiting}</Badge> : null}
          </Tab>
          <Tab value="schedules">Schedules</Tab>
          <Tab value="holidays">Holidays</Tab>
          <Tab value="kiosks">Reception kiosks</Tab>
        </TabsList>
        <TabsContent value="approvals">
          <Approvals />
        </TabsContent>
        <TabsContent value="schedules">
          <Schedules />
        </TabsContent>
        <TabsContent value="holidays">
          <Holidays />
        </TabsContent>
        <TabsContent value="kiosks">
          <Kiosks />
        </TabsContent>
      </Tabs>
    </>
  );
};
