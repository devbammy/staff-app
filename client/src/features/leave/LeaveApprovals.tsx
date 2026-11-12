import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { formatRange, formatWhen } from '@/lib/format';
import type { LeaveQueueItem } from '@/lib/types';
import { daysLabel, formatDays, useLeavePolicies, useLeaveQueue } from './hooks';

const QueueRow = ({ item, typeName }: { item: LeaveQueueItem; typeName: string }) => {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (decision: 'approved' | 'rejected') =>
      api.post<{ message: string }>(`/leave/${item._id}/decision`, {
        decision,
        note: note || undefined,
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['leave'] });
      qc.invalidateQueries({ queryKey: ['admin'] });
      qc.invalidateQueries({ queryKey: ['time'] });
      toast.success(r.message, { duration: 8000 });
    },
    onError: (e) => toast.error(e.message),
  });
  const person = typeof item.staff === 'object' && item.staff ? item.staff : null;
  const openDoc = async () => {
    try {
      const { url } = await api.get<{ url: string }>(`/leave/${item._id}/attachment`);
      window.location.assign(url);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const short = item.balance && item.days != null && item.days > item.balance.balance;
  const managerStep = item.stage === 'manager';

  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          <span className="font-[560]">{person?.name ?? 'Someone'}</span>{' '}
          <span className="text-muted">
            {person?.department?.name ? `${person.department.name}, ` : ''}
            {typeName.toLowerCase()}
          </span>
        </p>
        <Badge tone={managerStep ? 'late' : 'adire'}>
          {managerStep ? 'Team lead step' : 'HR step'}
        </Badge>
      </div>
      <dl className="grid grid-cols-[minmax(0,8rem)_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Dates</dt>
        <dd>
          {formatRange(item.startDate, item.endDate)}
          {item.days != null ? ` (${daysLabel(item.days)})` : ''}
        </dd>
        {item.balance ? (
          <>
            <dt className="text-muted">Balance</dt>
            <dd className={short ? 'text-absent' : undefined}>
              {formatDays(item.balance.balance)} before this request
              {short ? '. Not enough for this request.' : ''}
            </dd>
          </>
        ) : null}
        {item.reason ? (
          <>
            <dt className="text-muted">Why</dt>
            <dd>“{item.reason}”</dd>
          </>
        ) : null}
        {item.approvals?.length ? (
          <>
            <dt className="text-muted">So far</dt>
            <dd>
              {item.approvals
                .map(
                  (a) =>
                    `${a.by?.name ?? 'Team lead'} approved${a.note ? `: “${a.note}”` : ''}`,
                )
                .join('. ')}
            </dd>
          </>
        ) : null}
        <dt className="text-muted">Asked</dt>
        <dd>{formatWhen(item.createdAt)}</dd>
      </dl>
      {item.clashes.length ? (
        <p className="text-sm text-late">
          Also off then:{' '}
          {item.clashes
            .map(
              (c) =>
                `${c.name} (${formatRange(c.startDate, c.endDate)}${c.status === 'pending' ? ', requested' : ''})`,
            )
            .join('; ')}
          .
        </p>
      ) : null}
      {item.attachment ? (
        <button
          type="button"
          onClick={openDoc}
          className="inline-flex items-center gap-1.5 self-start text-sm text-adire hover:underline"
        >
          <Paperclip className="size-4" aria-hidden />
          Open the supporting document
        </button>
      ) : null}
      {item.canDecide ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label="Reply (optional)" className="flex-1">
            {(p) => (
              <Input
                {...p}
                value={note}
                placeholder="Shown to them with your decision"
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <div className="flex gap-2">
            <Button
              variant="danger"
              loading={decide.isPending && decide.variables === 'rejected'}
              onClick={() => decide.mutate('rejected')}
            >
              Reject
            </Button>
            <Button
              variant="primary"
              loading={decide.isPending && decide.variables === 'approved'}
              onClick={() => decide.mutate('approved')}
            >
              Approve leave
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
};

/** Leave waiting for this team lead (their step) or HR (any step). */
export const LeaveApprovals = () => {
  const queue = useLeaveQueue();
  const policies = useLeavePolicies();
  const name = (code: string) =>
    policies.data?.find((p) => p.code === code)?.name ?? code;
  return (
    <Surface>
      {queue.isPending ? (
        <Skeleton className="m-5 h-24" />
      ) : queue.isError ? (
        <ErrorNote error={queue.error} onRetry={() => queue.refetch()} />
      ) : queue.data.length === 0 ? (
        <EmptyState title="No leave waiting">
          Requests appear here when they need your decision.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {queue.data.map((item) => (
            <QueueRow key={item._id} item={item} typeName={name(item.leaveType)} />
          ))}
        </ul>
      )}
    </Surface>
  );
};
