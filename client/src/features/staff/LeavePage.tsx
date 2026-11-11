import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAttendancePolicy } from '@/features/attendance/hooks';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import {
  daysBetween,
  formatRange,
  formatWhen,
  lagosNow,
  plural,
  sentence,
} from '@/lib/format';
import type { LeaveType } from '@/lib/types';
import { useMyLeaves } from './hooks';

const TYPES: LeaveType[] = [
  'annual leave',
  'sick leave',
  'casual leave',
  'emergency leave',
  'unpaid leave',
];

type LeaveRules = {
  backdatableTypes: LeaveType[];
  maxBackdateDays: number;
  maxRequestDays: number;
};

const DEFAULT_RULES: LeaveRules = {
  backdatableTypes: ['sick leave', 'emergency leave'],
  maxBackdateDays: 14,
  maxRequestDays: 120,
};

/** Leave rules from HR settings, via the policy endpoint every user can read. */
const useLeaveRules = (): LeaveRules =>
  useAttendancePolicy().data?.leave ?? DEFAULT_RULES;

const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const ApplyLeave = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const rules = useLeaveRules();
  const today = lagosNow().dateKey;

  const schema = z
    .object({
      leaveType: z.enum(TYPES as [LeaveType, ...LeaveType[]], {
        message: 'Choose a type of leave',
      }),
      startDate: z.string().min(1, 'Choose a start date'),
      endDate: z.string().min(1, 'Choose an end date'),
      reason: z.string().trim().min(3, 'Tell HR briefly why').max(2000),
    })
    .refine((v) => v.endDate >= v.startDate, {
      path: ['endDate'],
      message: 'End date must be on or after the start date',
    })
    .refine((v) => daysBetween(v.startDate, v.endDate) <= rules.maxRequestDays, {
      path: ['endDate'],
      message: `A single request can be at most ${rules.maxRequestDays} days`,
    });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { reason: '' },
  });
  const [type, start, end] = useWatch({
    control: form.control,
    name: ['leaveType', 'startDate', 'endDate'],
  });
  const minStart = rules.backdatableTypes.includes(type)
    ? addDays(today, -rules.maxBackdateDays)
    : today;
  const days = start && end && end >= start ? daysBetween(start, end) : 0;

  const apply = useMutation({
    mutationFn: (v: Values) => api.post('/leave/apply', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leave'] });
      toast.success('Leave request sent to HR');
      form.reset({ reason: '' });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Request leave"
        description="HR reviews requests. You'll see the decision here."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="leave-form"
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
            {(p) => (
              <Select {...p} defaultValue="" {...form.register('leaveType')}>
                <option value="" disabled>
                  Choose
                </option>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {sentence(t)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="First day"
              error={errors.startDate?.message}
              hint={
                type && rules.backdatableTypes.includes(type)
                  ? `Can be up to ${rules.maxBackdateDays} days ago`
                  : undefined
              }
            >
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={minStart}
                  {...form.register('startDate')}
                />
              )}
            </Field>
            <Field label="Last day" error={errors.endDate?.message}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={start || minStart}
                  {...form.register('endDate')}
                />
              )}
            </Field>
          </div>
          {days ? (
            <p className="text-sm text-muted">
              {plural(days, 'day')}, including weekends.
            </p>
          ) : null}
          <Field label="Reason" error={errors.reason?.message}>
            {(p) => <Textarea {...p} rows={3} {...form.register('reason')} />}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const LeavePage = () => {
  const leaves = useMyLeaves();
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => leaves.data ?? [], [leaves.data]);

  return (
    <>
      <PageHeader
        title="Leave"
        description="Request time off and follow HR's decisions."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            Request leave
          </Button>
        }
      />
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
            Planning time off? Send a request and HR will review it.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {sorted.map((l) => (
              <li key={l._id} className="flex items-start gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-[560]">{sentence(l.leaveType)}</p>
                  <p className="text-sm text-muted tabular">
                    {formatRange(l.startDate, l.endDate)} (
                    {plural(daysBetween(l.startDate, l.endDate), 'day')})
                  </p>
                  {l.reason ? (
                    <p className="mt-1 line-clamp-2 text-sm">{l.reason}</p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted">
                    {l.status === 'pending'
                      ? `Sent ${formatWhen(l.createdAt)}`
                      : `${sentence(l.status)} ${formatWhen(l.reviewedAt ?? l.createdAt)}`}
                  </p>
                </div>
                <StatusBadge status={l.status} />
              </li>
            ))}
          </ul>
        )}
      </Surface>
      <ApplyLeave open={open} onOpenChange={setOpen} />
    </>
  );
};
