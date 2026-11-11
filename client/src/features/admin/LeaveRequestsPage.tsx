import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Avatar, EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DetailList,
  PageHeader,
  Pagination,
  Tab,
  Tabs,
  TabsList,
} from '@/components/ui/page';
import { daysBetween, formatRange, formatWhen, plural, sentence } from '@/lib/format';
import type { Leave, PageMeta } from '@/lib/types';

const who = (l: Leave) => (typeof l.staff === 'object' && l.staff ? l.staff : null);

const LeaveSheet = ({ leave, onClose }: { leave: Leave; onClose: () => void }) => {
  const qc = useQueryClient();
  const decide = useMutation({
    mutationFn: (status: 'approved' | 'rejected') =>
      api.put<{ message: string }>(`/leave/${leave._id}/status`, { status }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      // The server explains any absences/penalties it reversed
      toast.success(r.message, { duration: 10_000 });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const p = who(leave);
  const days = daysBetween(leave.startDate, leave.endDate);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${p?.name ?? 'Staff'}: ${sentence(leave.leaveType).toLowerCase()}`}
        description={p?.department?.name ?? undefined}
        footer={
          leave.status === 'pending' ? (
            <>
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
            </>
          ) : null
        }
      >
        <div className="flex flex-col gap-5">
          <DetailList
            items={[
              ['Status', <StatusBadge key="s" status={leave.status} />],
              [
                'Dates',
                `${formatRange(leave.startDate, leave.endDate)} (${plural(days, 'day')})`,
              ],
              ['Requested', formatWhen(leave.createdAt)],
              ...(leave.reviewedAt
                ? ([
                    [
                      `${sentence(leave.status)} by`,
                      `${leave.reviewedByEmail ?? 'HR'}, ${formatWhen(leave.reviewedAt)}`,
                    ],
                  ] as Array<[string, string]>)
                : []),
            ]}
          />
          {leave.reason ? (
            <div>
              <h3 className="mb-1 text-sm font-[560]">Reason</h3>
              <p className="whitespace-pre-line">{leave.reason}</p>
            </div>
          ) : null}
          {leave.status === 'pending' ? (
            <p className="rounded-control bg-surface-2 px-3 py-2.5 text-sm text-muted">
              Decisions are final. Approving leave for past days changes recorded absences
              to leave and reverses those absence penalties, unless that month&rsquo;s
              payroll has already been generated.
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const LeaveRequestsPage = () => {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | ''>(
    'pending',
  );
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Leave | null>(null);
  const focus = params.get('focus');

  const list = useQuery({
    queryKey: ['admin', 'leave', 'list', status, page],
    queryFn: () =>
      api.get<{ leaves: Leave[]; meta: PageMeta }>('/leave/all', {
        status: status || undefined,
        page,
        limit: 25,
      }),
    placeholderData: keepPreviousData,
  });

  // Open a request linked from the Overview
  useEffect(() => {
    if (focus && list.data) {
      const hit = list.data.leaves.find((l) => l._id === focus);
      if (hit) setOpen(hit);
    }
  }, [focus, list.data]);

  return (
    <>
      <PageHeader
        title="Leave requests"
        description="Approve or reject time off. Staff see your decision straight away."
      />
      <Tabs
        value={status || 'all'}
        onValueChange={(v) => (
          setStatus(v === 'all' ? '' : (v as 'pending')),
          setPage(1)
        )}
      >
        <TabsList>
          <Tab value="pending">Waiting</Tab>
          <Tab value="approved">Approved</Tab>
          <Tab value="rejected">Rejected</Tab>
          <Tab value="all">All</Tab>
        </TabsList>
      </Tabs>
      <Surface>
        {list.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data.leaves.length ? (
          <EmptyState
            title={status === 'pending' ? 'No requests waiting' : 'Nothing here'}
          >
            {status === 'pending'
              ? 'New leave requests appear here for a decision.'
              : null}
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {list.data.leaves.map((l) => {
                const p = who(l);
                return (
                  <li key={l._id}>
                    <button
                      type="button"
                      onClick={() => setOpen(l)}
                      className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-surface-2"
                    >
                      <Avatar name={p?.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-[560]">
                          {p?.name ?? 'Staff'},{' '}
                          <span className="font-normal">{l.leaveType}</span>
                        </span>
                        <span className="text-sm text-muted tabular">
                          {formatRange(l.startDate, l.endDate)} (
                          {plural(daysBetween(l.startDate, l.endDate), 'day')})
                          {p?.department?.name ? `, ${p.department.name}` : ''}
                        </span>
                      </span>
                      <StatusBadge status={l.status} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pagination meta={list.data.meta} onPage={setPage} />
          </>
        )}
      </Surface>
      {open ? (
        <LeaveSheet
          leave={open}
          onClose={() => {
            setOpen(null);
            if (focus) setParams({}, { replace: true });
          }}
        />
      ) : null}
    </>
  );
};
