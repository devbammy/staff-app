import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTeamClaims } from '@/features/expenses/hooks';
import { TeamExpenseApprovals } from '@/features/expenses/ExpensePages';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  FilterBar,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { formatDate, formatTime, formatWorkDate, formatWorkDay } from '@/lib/format';
import type { AttendanceCorrection, OvertimeItem, Timesheet } from '@/lib/types';
import {
  formatMinutes,
  useApprovalCounts,
  useCorrectionQueue,
  useOvertimeQueue,
  useTimesheetQueue,
} from './hooks';
import { useLeaveQueue } from '@/features/leave/hooks';
import { LeaveApprovals } from '@/features/leave/LeaveApprovals';

const nameOf = (s: unknown) =>
  typeof s === 'object' && s ? (s as { name: string }).name : 'Someone';

/** Approve / reject with an optional reply, for one row. */
const Decide = ({
  url,
  approveLabel,
  rejectLabel = 'Reject',
  onDone,
}: {
  url: string;
  approveLabel: string;
  rejectLabel?: string;
  onDone: (decision: 'approved' | 'rejected') => void;
}) => {
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (decision: 'approved' | 'rejected') =>
      api.post<{ message: string }>(url, { decision, note: note || undefined }),
    onSuccess: (r, decision) => {
      toast.success(r.message);
      onDone(decision);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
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
          {rejectLabel}
        </Button>
        <Button
          variant="primary"
          loading={decide.isPending && decide.variables === 'approved'}
          onClick={() => decide.mutate('approved')}
        >
          {approveLabel}
        </Button>
      </div>
    </div>
  );
};

const useRefresh = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['time'] });
    qc.invalidateQueries({ queryKey: ['admin'] });
  };
};

const StatusFilter = ({
  value,
  onChange,
  pendingLabel,
  pendingValue = 'pending',
}: {
  value: string;
  onChange: (v: string) => void;
  pendingLabel: string;
  pendingValue?: string;
}) => (
  <FilterBar>
    <Field label="Show">
      {(p) => (
        <Select
          {...p}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-48"
        >
          <option value={pendingValue}>{pendingLabel}</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="all">All</option>
        </Select>
      )}
    </Field>
  </FilterBar>
);

const describeCurrent = (c: AttendanceCorrection) => {
  const cur = c.current;
  if (!cur) return 'No record for that day';
  const times = [
    cur.clockInTime ? `in ${formatTime(cur.clockInTime)}` : 'no clock-in',
    cur.clockOutTime ? `out ${formatTime(cur.clockOutTime)}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return `${cur.status === 'absent' ? 'Marked absent' : cur.status === 'late' ? 'Late' : cur.status === 'present' ? 'On time' : cur.status}, ${times}`;
};

const Corrections = () => {
  const [status, setStatus] = useState('pending');
  const list = useCorrectionQueue(status);
  const refresh = useRefresh();
  return (
    <>
      <StatusFilter value={status} onChange={setStatus} pendingLabel="Waiting for you" />
      <Surface>
        {list.isPending ? (
          <Skeleton className="m-5 h-20" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState title={status === 'pending' ? 'No fixes waiting' : 'Nothing here'}>
            When someone asks to fix a missed or wrong clock-in, it appears here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((c) => (
              <li key={c._id} className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p>
                    <span className="font-[560]">{nameOf(c.staff)}</span>{' '}
                    <span className="text-muted">for {formatWorkDay(c.date)}</span>
                  </p>
                  {c.status !== 'pending' ? <StatusBadge status={c.status} /> : null}
                </div>
                <dl className="grid grid-cols-[minmax(0,8rem)_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted">Recorded</dt>
                  <dd>{describeCurrent(c)}</dd>
                  <dt className="text-muted">Asks for</dt>
                  <dd>
                    {[c.clockIn && `in ${c.clockIn}`, c.clockOut && `out ${c.clockOut}`]
                      .filter(Boolean)
                      .join(', ')}
                  </dd>
                  <dt className="text-muted">Why</dt>
                  <dd>“{c.reason}”</dd>
                  {c.outcome?.statusAfter ? (
                    <>
                      <dt className="text-muted">Result</dt>
                      <dd>
                        {c.outcome.statusAfter === 'late' ? 'Late' : 'On time'}
                        {c.outcome.penaltiesReversed
                          ? `, ${c.outcome.penaltiesReversed} penalty reversed`
                          : ''}
                        {c.outcome.penaltiesAdded ? `, late penalty added` : ''}
                      </dd>
                    </>
                  ) : null}
                </dl>
                {c.status === 'pending' ? (
                  <Decide
                    url={`/attendance/corrections/${c._id}/decision`}
                    approveLabel="Approve fix"
                    onDone={refresh}
                  />
                ) : c.reviewNote ? (
                  <p className="text-sm text-muted">
                    {c.reviewedBy?.name ?? 'Reviewer'}: “{c.reviewNote}”
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Surface>
    </>
  );
};

const Overtime = () => {
  const [status, setStatus] = useState('pending');
  const list = useOvertimeQueue(status);
  const refresh = useRefresh();
  return (
    <>
      <StatusFilter value={status} onChange={setStatus} pendingLabel="Waiting for you" />
      <Surface>
        {list.isPending ? (
          <Skeleton className="m-5 h-20" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState
            title={status === 'pending' ? 'No overtime waiting' : 'Nothing here'}
          >
            Time worked past the end of someone’s day appears here for approval.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((o: OvertimeItem) => (
              <li key={o._id} className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p>
                    <span className="font-[560]">{nameOf(o.staff)}</span>{' '}
                    <span className="text-muted">on {formatWorkDay(o.date)}</span>
                  </p>
                  <span className="flex items-center gap-2">
                    <Badge tone="adire">{formatMinutes(o.overtimeMinutes)}</Badge>
                    {o.overtimeStatus !== 'pending' ? (
                      <StatusBadge status={o.overtimeStatus} />
                    ) : null}
                  </span>
                </div>
                <p className="text-sm text-muted">
                  In {formatTime(o.clockInTime)}, out {formatTime(o.clockOutTime)}. The
                  day ended at {formatTime(o.scheduledEnd)}.
                </p>
                {o.overtimeStatus === 'pending' ? (
                  <Decide
                    url={`/attendance/overtime/${o._id}/decision`}
                    approveLabel="Approve overtime"
                    onDone={refresh}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Surface>
    </>
  );
};

const Timesheets = () => {
  const [status, setStatus] = useState('submitted');
  const list = useTimesheetQueue(status);
  const refresh = useRefresh();
  return (
    <>
      <StatusFilter
        value={status}
        onChange={setStatus}
        pendingLabel="Waiting for you"
        pendingValue="submitted"
      />
      <Surface>
        {list.isPending ? (
          <Skeleton className="m-5 h-20" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState
            title={status === 'submitted' ? 'No timesheets waiting' : 'Nothing here'}
          >
            Contract and part-time staff send their weekly hours here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((t: Timesheet) => (
              <li key={t._id} className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p>
                    <span className="font-[560]">{nameOf(t.staff)}</span>{' '}
                    <span className="text-muted">
                      week of {formatWorkDate(t.weekStart)}
                    </span>
                  </p>
                  <span className="flex items-center gap-2">
                    <Badge tone="adire">{t.totalHours} h</Badge>
                    {t.status !== 'submitted' ? <StatusBadge status={t.status} /> : null}
                  </span>
                </div>
                <ul className="text-sm">
                  {t.entries.map((e) => (
                    <li key={e.date} className="flex gap-3">
                      <span className="w-28 text-muted">{formatWorkDay(e.date)}</span>
                      <span className="w-12 tabular">{e.hours} h</span>
                      <span className="text-muted">{e.note}</span>
                    </li>
                  ))}
                </ul>
                {t.submittedAt ? (
                  <p className="text-xs text-muted">Sent {formatDate(t.submittedAt)}</p>
                ) : null}
                {t.status === 'submitted' ? (
                  <Decide
                    url={`/timesheets/${t._id}/decision`}
                    approveLabel="Approve hours"
                    rejectLabel="Send back"
                    onDone={refresh}
                  />
                ) : t.reviewNote ? (
                  <p className="text-sm text-muted">
                    {t.reviewedBy?.name ?? 'Reviewer'}: “{t.reviewNote}”
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Surface>
    </>
  );
};

/** Corrections, overtime and timesheets waiting for this approver. */
export const Approvals = ({
  withLeave = false,
  withExpenses = false,
}: {
  withLeave?: boolean;
  withExpenses?: boolean;
}) => {
  const counts = useApprovalCounts();
  const leave = useLeaveQueue(withLeave);
  const expenses = useTeamClaims(withExpenses);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(
    params.get('tab') ?? (withLeave ? 'leave' : 'corrections'),
  );
  const waitingClaims = expenses.data?.filter(
    (c) => c.status === 'pending' && c.stage === 'manager',
  ).length;
  const badge = (n?: number) => (n ? <Badge tone="late">{n}</Badge> : null);
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList>
        {withLeave ? <Tab value="leave">Leave {badge(leave.data?.length)}</Tab> : null}
        <Tab value="corrections">Fixes {badge(counts.data?.corrections)}</Tab>
        <Tab value="overtime">Overtime {badge(counts.data?.overtime)}</Tab>
        <Tab value="timesheets">Timesheets {badge(counts.data?.timesheets)}</Tab>
        {withExpenses ? (
          <Tab value="expenses">Expenses {badge(waitingClaims)}</Tab>
        ) : null}
      </TabsList>
      {withExpenses ? (
        <TabsContent value="expenses">
          <TeamExpenseApprovals />
        </TabsContent>
      ) : null}
      {withLeave ? (
        <TabsContent value="leave">
          <LeaveApprovals />
        </TabsContent>
      ) : null}
      <TabsContent value="corrections">
        <Corrections />
      </TabsContent>
      <TabsContent value="overtime">
        <Overtime />
      </TabsContent>
      <TabsContent value="timesheets">
        <Timesheets />
      </TabsContent>
    </Tabs>
  );
};

/** Team leads: approvals for the people who report to them. */
export const TeamApprovalsPage = () => (
  <>
    <PageHeader
      title="Approvals"
      description="Leave, attendance fixes, overtime, timesheets and expenses from the people who report to you."
    />
    <Approvals withLeave withExpenses />
  </>
);
