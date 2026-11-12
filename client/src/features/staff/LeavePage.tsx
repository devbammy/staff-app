import { useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAttendancePolicy } from '@/features/attendance/hooks';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  MonthPicker,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import {
  daysBetween,
  formatRange,
  formatWhen,
  formatWorkDate,
  lagosNow,
  plural,
} from '@/lib/format';
import type { Leave, LeavePolicy } from '@/lib/types';
import {
  daysLabel,
  formatDays,
  STAGE_TEXT,
  useLeavePolicies,
  useLeavePreview,
  useMyBalances,
} from '@/features/leave/hooks';
import { LeaveCalendar } from '@/features/leave/LeaveCalendar';
import { useMyLeaves } from './hooks';

const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const schema = z
  .object({
    leaveType: z.string().min(1, 'Choose a type of leave'),
    startDate: z.string().min(1, 'Choose a start date'),
    endDate: z.string().min(1, 'Choose an end date'),
    reason: z.string().trim().min(3, 'Tell your team lead briefly why').max(2000),
  })
  .refine((v) => v.endDate >= v.startDate, {
    path: ['endDate'],
    message: 'End date must be on or after the start date',
  });
type Values = z.infer<typeof schema>;

const policyName = (policies: LeavePolicy[] | undefined, code: string) =>
  policies?.find((p) => p.code === code)?.name ??
  code.charAt(0).toUpperCase() + code.slice(1);

const ApplyLeave = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const policies = useLeavePolicies();
  const rules = useAttendancePolicy().data?.leave;
  const today = lagosNow().dateKey;
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { reason: '' },
  });
  const [type, start, end] = useWatch({
    control: form.control,
    name: ['leaveType', 'startDate', 'endDate'],
  });
  const policy = policies.data?.find((p) => p.code === type);
  const minStart = policy?.backdatable
    ? addDays(today, -(rules?.maxBackdateDays ?? 14))
    : today;
  const preview = useLeavePreview(type ?? '', start ?? '', end || start || '');
  const p = preview.data;

  const apply = useMutation({
    mutationFn: (v: Values) => {
      const file = fileRef.current?.files?.[0];
      if (!file) return api.post<{ message: string }>('/leave/apply', v);
      const body = new FormData();
      Object.entries(v).forEach(([k, val]) => body.append(k, val));
      body.append('attachment', file);
      return api.post<{ message: string }>('/leave/apply', body);
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['leave'] });
      toast.success(r.message);
      form.reset({ reason: '' });
      setFileName('');
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;
  const needsFile = Boolean(p?.ok && p.needsAttachment);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Request leave"
        description="Your team lead approves it first, then HR."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="leave-form"
            disabled={Boolean(p && !p.ok) || (needsFile && !fileName)}
            loading={apply.isPending}
          >
            Send request
          </Button>
        }
      >
        <form
          id="leave-form"
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit((v) => apply.mutate(v))}
          noValidate
        >
          <Field label="Type of leave" error={errors.leaveType?.message}>
            {(f) => (
              <Select {...f} defaultValue="" {...form.register('leaveType')}>
                <option value="" disabled>
                  Choose
                </option>
                {policies.data?.map((t) => (
                  <option key={t.code} value={t.code} disabled={t.ok === false}>
                    {t.name}
                    {t.ok === false ? ' (not available yet)' : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {policy?.ok === false && policy.reason ? (
            <p className="text-sm text-muted">{policy.reason}</p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="First day"
              error={errors.startDate?.message}
              hint={
                policy?.backdatable
                  ? `Can be up to ${rules?.maxBackdateDays ?? 14} days ago`
                  : undefined
              }
            >
              {(f) => (
                <Input
                  {...f}
                  type="date"
                  min={minStart}
                  {...form.register('startDate')}
                />
              )}
            </Field>
            <Field label="Last day" error={errors.endDate?.message}>
              {(f) => (
                <Input
                  {...f}
                  type="date"
                  min={start || minStart}
                  {...form.register('endDate')}
                />
              )}
            </Field>
          </div>

          {p ? (
            <div
              className="flex flex-col gap-2 rounded-control bg-surface-2 p-3 text-sm"
              aria-live="polite"
            >
              {p.ok ? (
                <p>
                  <span className="font-[560]">
                    {plural(p.days ?? 0, p.countsCalendarDays ? 'day' : 'working day')}
                  </span>
                  {p.balances?.length
                    ? `. You’ll have ${p.balances.map((b) => formatDays(b.available - (p.days ?? 0))).join(' / ')} left after this.`
                    : '.'}
                  {!p.countsCalendarDays
                    ? ' Weekends, rest days and holidays don’t count.'
                    : ''}
                </p>
              ) : (
                <p className="text-absent">{p.message}</p>
              )}
              {p.clashes?.length ? (
                <p className="text-late">
                  Also off then:{' '}
                  {p.clashes
                    .map(
                      (c) =>
                        `${c.name} (${formatRange(c.startDate, c.endDate)}${c.status === 'pending' ? ', requested' : ''})`,
                    )
                    .join('; ')}
                  .
                </p>
              ) : null}
            </div>
          ) : null}

          <Field
            label={needsFile ? 'Supporting document' : 'Supporting document (optional)'}
            hint={
              needsFile
                ? 'Needed for this request, for example a sick note. PDF or photo, up to 5 MB.'
                : 'PDF or photo, up to 5 MB.'
            }
          >
            {(f) => (
              <Input
                {...f}
                ref={fileRef}
                type="file"
                accept=".pdf,image/*"
                onChange={(e) => setFileName(e.target.files?.[0]?.name ?? '')}
              />
            )}
          </Field>
          <Field label="Reason" error={errors.reason?.message}>
            {(f) => <Textarea {...f} rows={3} {...form.register('reason')} />}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const Balances = ({ year }: { year: number }) => {
  const balances = useMyBalances(year);
  if (balances.isPending) return <Skeleton className="mb-6 h-24 w-full" />;
  if (balances.isError)
    return <ErrorNote error={balances.error} onRetry={() => balances.refetch()} />;
  if (!balances.data.length) return null;
  return (
    <dl className="mb-6 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
      {balances.data.map((b) => (
        <div
          key={b.leaveType}
          className={b.eligible === false ? 'opacity-60' : undefined}
        >
          <dt className="text-sm text-muted">{b.name}</dt>
          <dd className="flex flex-col gap-0.5">
            <span className="text-3xl font-[500] tabular">
              {formatDays(b.available)}
              <span className="ml-1 text-base text-muted">left</span>
            </span>
            <span className="text-sm text-muted">
              {formatDays(b.used)} used
              {b.pending ? `, ${formatDays(b.pending)} waiting` : ''}
              {b.accrual === 'monthly' ? `, ${formatDays(b.credited)} earned so far` : ''}
            </span>
            {b.carriedOver && b.carryExpiresAt ? (
              <span className="text-sm text-late">
                Includes {daysLabel(b.carriedOver)} from last year, to use by{' '}
                {formatWorkDate(b.carryExpiresAt)}
              </span>
            ) : null}
            {b.eligible === false && b.reason ? (
              <span className="text-sm">{b.reason}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const statusLine = (l: Leave) => {
  if (l.status === 'pending')
    return `${STAGE_TEXT[l.stage ?? 'hr']}. Sent ${formatWhen(l.createdAt)}.`;
  if (l.status === 'cancelled')
    return `Cancelled ${formatWhen(l.cancelledAt ?? l.createdAt)}.`;
  const last = l.approvals?.at(-1);
  const who = last?.by?.name ? ` by ${last.by.name}` : '';
  return `${l.status === 'approved' ? 'Approved' : 'Not approved'}${who} ${formatWhen(l.reviewedAt ?? last?.at ?? l.createdAt)}.`;
};

export const LeavePage = () => {
  const qc = useQueryClient();
  const leaves = useMyLeaves();
  const policies = useLeavePolicies();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Leave | null>(null);
  const today = lagosNow().dateKey;
  const [month, setMonth] = useState(lagosNow().monthKey);
  const sorted = useMemo(() => leaves.data ?? [], [leaves.data]);

  const cancel = useMutation({
    mutationFn: (l: Leave) => api.post(`/leave/${l._id}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leave'] });
      setCancelling(null);
      toast.success('Leave cancelled');
    },
    onError: (e) => toast.error(e.message),
  });
  const openDoc = async (l: Leave) => {
    try {
      const { url } = await api.get<{ url: string }>(`/leave/${l._id}/attachment`);
      window.location.assign(url);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const cancellable = (l: Leave) =>
    l.status === 'pending' ||
    (l.status === 'approved' && l.startDate.slice(0, 10) > today);

  return (
    <>
      <PageHeader
        title="Leave"
        description="Your balance, your requests, and who’s off in your team."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            Request leave
          </Button>
        }
      />
      <Balances year={Number(today.slice(0, 4))} />
      <Tabs defaultValue="mine">
        <TabsList>
          <Tab value="mine">Your requests</Tab>
          <Tab value="team">Team calendar</Tab>
        </TabsList>
        <TabsContent value="mine">
          <Surface>
            {leaves.isPending ? (
              <div className="flex flex-col gap-3 p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            ) : leaves.isError ? (
              <ErrorNote error={leaves.error} onRetry={() => leaves.refetch()} />
            ) : !sorted.length ? (
              <EmptyState
                title="No leave requests yet"
                action={
                  <Button variant="primary" onClick={() => setOpen(true)}>
                    Request leave
                  </Button>
                }
              >
                Planning time off? Send a request; your team lead and then HR approve it.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {sorted.map((l) => (
                  <li
                    key={l._id}
                    className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-[560]">
                        {policyName(policies.data, l.leaveType)}
                        {l.attachment ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-sm font-normal text-adire hover:underline"
                            onClick={() => openDoc(l)}
                          >
                            <Paperclip className="size-3.5" aria-hidden />
                            Document
                          </button>
                        ) : null}
                      </p>
                      <p className="text-sm text-muted tabular">
                        {formatRange(l.startDate, l.endDate)} (
                        {l.days != null
                          ? daysLabel(l.days)
                          : plural(daysBetween(l.startDate, l.endDate), 'day')}
                        )
                        {l.recalledAt && l.originalEndDate
                          ? `, ended early (was to ${formatWorkDate(l.originalEndDate)})`
                          : ''}
                      </p>
                      {l.reason ? (
                        <p className="mt-1 line-clamp-2 text-sm">{l.reason}</p>
                      ) : null}
                      <p className="mt-1 text-xs text-muted">{statusLine(l)}</p>
                      {l.approvals
                        ?.filter((a) => a.note)
                        .map((a) => (
                          <p key={a.at} className="mt-1 text-sm">
                            {a.by?.name ?? (a.level === 'hr' ? 'HR' : 'Team lead')}: “
                            {a.note}”
                          </p>
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                      {l.status === 'pending' && l.stage ? (
                        <Badge tone="late">{STAGE_TEXT[l.stage]}</Badge>
                      ) : (
                        <StatusBadge status={l.status} />
                      )}
                      {cancellable(l) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setCancelling(l)}
                        >
                          Cancel
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </TabsContent>
        <TabsContent value="team">
          <div className="mb-4 flex justify-end">
            <MonthPicker value={month} onChange={setMonth} />
          </div>
          <Surface>
            <LeaveCalendar month={month} />
          </Surface>
        </TabsContent>
      </Tabs>
      <ApplyLeave open={open} onOpenChange={setOpen} />
      <ConfirmDialog
        open={Boolean(cancelling)}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this leave?"
        description={
          cancelling?.status === 'approved'
            ? 'It was approved. The days go back to your balance.'
            : 'Your team lead and HR won’t see it any more.'
        }
        confirmLabel="Cancel leave"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancelling && cancel.mutate(cancelling)}
      />
    </>
  );
};
