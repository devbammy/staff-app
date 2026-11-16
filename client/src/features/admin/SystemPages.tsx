import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ChevronDown, LocateFixed, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { FilterBar, PageHeader, Pagination } from '@/components/ui/page';
import { cn } from '@/lib/cn';
import { formatDate, formatTime, lagosNow, plural } from '@/lib/format';
import type { ClockInMethod, DayMode, LeaveType, PageMeta } from '@/lib/types';
import { WEEKDAY_NAMES } from '@/features/time/hooks';

// ======================= Insights =======================
interface DeptInsight {
  department: string;
  members: number;
  stats: {
    tasks: number;
    completed: number;
    pending: number;
    avgCompletionTimeHours: number;
    avgNotificationReadRate: number;
    taskPerMember: number;
  };
  recommendations: string[];
  status: 'healthy' | 'attention' | 'no-data';
}

export const InsightsPage = () => {
  const insights = useQuery({
    queryKey: ['admin', 'insights'],
    queryFn: async () =>
      (await api.get<{ data: DeptInsight[] }>('/admin/recommendations')).data,
  });
  const reading = useQuery({
    queryKey: ['admin', 'insights', 'reading'],
    queryFn: async () =>
      (
        await api.get<{
          data: Array<{
            departmentId: string;
            departmentName: string;
            totalNotifications: number;
            readRate: number;
          }>;
        }>('/announcements/analytics/departments')
      ).data,
  });
  const order = { attention: 0, healthy: 1, 'no-data': 2 };

  return (
    <>
      <PageHeader
        title="Insights"
        description="How each department is doing on tasks and communication, with suggestions where something needs attention."
      />
      {insights.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : insights.isError ? (
        <ErrorNote error={insights.error} onRetry={() => insights.refetch()} />
      ) : !insights.data.length ? (
        <Surface>
          <EmptyState title="No departments yet">
            Insights appear once people are grouped into departments.
          </EmptyState>
        </Surface>
      ) : (
        <div className="flex flex-col gap-4">
          {[...insights.data]
            .sort((a, b) => order[a.status] - order[b.status])
            .map((d) => {
              const done = d.stats.tasks
                ? Math.round((d.stats.completed / d.stats.tasks) * 100)
                : 0;
              return (
                <Surface key={d.department}>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
                    <div>
                      <h2 className="text-lg font-bold">{d.department}</h2>
                      <p className="text-sm text-muted">
                        {plural(d.members, 'person', 'people')}
                      </p>
                    </div>
                    <Badge
                      tone={
                        d.status === 'attention'
                          ? 'late'
                          : d.status === 'healthy'
                            ? 'ontime'
                            : 'neutral'
                      }
                    >
                      {d.status === 'attention'
                        ? 'Needs attention'
                        : d.status === 'healthy'
                          ? 'On track'
                          : 'Not enough data'}
                    </Badge>
                  </div>
                  <div className="grid gap-6 p-5 md:grid-cols-[1fr_1fr]">
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                      <div>
                        <dt className="text-muted">Tasks done</dt>
                        <dd className="text-xl font-[500] tabular">
                          {d.stats.completed}{' '}
                          <span className="text-sm text-muted">
                            of {d.stats.tasks} ({done}%)
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Tasks per person</dt>
                        <dd className="text-xl font-[500] tabular">
                          {d.stats.taskPerMember}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Average time to finish</dt>
                        <dd className="text-xl font-[500] tabular">
                          {d.stats.avgCompletionTimeHours
                            ? `${Math.round((d.stats.avgCompletionTimeHours / 24) * 10) / 10} days`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Team notices read</dt>
                        <dd className="text-xl font-[500] tabular">
                          {d.stats.avgNotificationReadRate}%
                        </dd>
                      </div>
                    </dl>
                    {d.recommendations.length ? (
                      <ul className="flex flex-col gap-2 text-sm">
                        {d.recommendations.map((r) => (
                          <li key={r} className="rounded-control bg-surface-2 px-3 py-2">
                            {r}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </Surface>
              );
            })}
        </div>
      )}

      {reading.data?.length ? (
        <Surface className="mt-6" aria-labelledby="reading">
          <SurfaceHeader id="reading" title="Announcements read, by department">
            Share of company and team notices opened by people in each department.
          </SurfaceHeader>
          <ul className="flex flex-col gap-3 p-5">
            {reading.data.map((r) => (
              <li
                key={r.departmentId}
                className="grid grid-cols-[minmax(0,10rem)_1fr_3rem] items-center gap-3 text-sm"
              >
                <span className="truncate">{r.departmentName}</span>
                <span
                  className="h-2 overflow-hidden rounded-full bg-ink/[0.07]"
                  aria-hidden
                >
                  <span
                    className="block h-full bg-adire"
                    style={{ width: `${r.readRate}%` }}
                  />
                </span>
                <span className="text-right tabular">{r.readRate}%</span>
              </li>
            ))}
          </ul>
        </Surface>
      ) : null}
    </>
  );
};

// ======================= Audit log =======================
interface AuditEntry {
  _id: string;
  action: string;
  actor: { type: 'admin' | 'staff' | 'system'; email?: string; name?: string };
  entity: { type: string; label?: string };
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  ip?: string;
  createdAt: string;
}

const ACTION_LABEL: Record<string, string> = {
  'staff.create': 'Added a person',
  'staff.update': 'Changed a person’s details',
  'staff.deactivate': 'Deactivated a person',
  'staff.reactivate': 'Reactivated a person',
  'staff.admin_role': 'Changed admin access',
  'department.create': 'Created a department',
  'department.team_lead': 'Changed a team lead',
  'department.members': 'Changed department members',
  'payroll.generate': 'Generated payroll',
  'payroll.mark_paid': 'Marked payroll paid',
  'leave.approved': 'Approved leave',
  'leave.rejected': 'Rejected leave',
  'review.create': 'Wrote a review',
  'deduction.create': 'Recorded a penalty',
  'settings.update': 'Changed settings',
  'ticket.status': 'Changed a ticket’s status',
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in',
  'auth.lockout': 'Account locked',
  'auth.password_changed': 'Changed password',
  'auth.password_reset': 'Reset password by email',
};

const AREAS = [
  ['', 'Everything'],
  ['staff.', 'People'],
  ['department.', 'Departments'],
  ['payroll.', 'Payroll'],
  ['deduction.', 'Penalties'],
  ['leave.', 'Leave'],
  ['settings.', 'Settings'],
  ['auth.', 'Sign-ins and passwords'],
] as const;

const show = (v: unknown) =>
  v === null || v === undefined || v === ''
    ? '—'
    : typeof v === 'object'
      ? JSON.stringify(v)
      : String(v);

const ChangeTable = ({
  before,
  after,
}: {
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}) => {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  if (!keys.length)
    return <p className="text-sm text-muted">No field changes recorded.</p>;
  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead>
        <tr className="text-xs text-muted">
          <th scope="col" className="w-1/4 py-1 font-[560]">
            Field
          </th>
          <th scope="col" className="py-1 font-[560]">
            Before
          </th>
          <th scope="col" className="py-1 font-[560]">
            After
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {keys.map((k) => (
          <tr key={k}>
            <td className="py-1.5 pr-2 align-top text-muted">{k}</td>
            <td className="break-all py-1.5 pr-2 align-top">{show(before?.[k])}</td>
            <td className="break-all py-1.5 align-top font-[560]">{show(after?.[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const AuditLogPage = () => {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['admin', 'audit', action, from, to, page],
    queryFn: () =>
      api.get<{ entries: AuditEntry[]; meta: PageMeta }>('/admin/audit-logs', {
        action: action || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        limit: 50,
      }),
    placeholderData: keepPreviousData,
  });
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => (set(v), setPage(1));

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Who changed what, and when. Entries can’t be edited or deleted."
      />
      <FilterBar>
        <Field label="Area">
          {(p) => (
            <Select
              {...p}
              value={action}
              onChange={(e) => reset(setAction)(e.target.value)}
              className="w-56"
            >
              {AREAS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="From">
          {(p) => (
            <Input
              {...p}
              type="date"
              value={from}
              max={to || lagosNow().dateKey}
              onChange={(e) => reset(setFrom)(e.target.value)}
              className="w-44"
            />
          )}
        </Field>
        <Field label="To">
          {(p) => (
            <Input
              {...p}
              type="date"
              value={to}
              min={from}
              max={lagosNow().dateKey}
              onChange={(e) => reset(setTo)(e.target.value)}
              className="w-44"
            />
          )}
        </Field>
      </FilterBar>
      <Surface>
        {list.isPending ? (
          <div className="p-5">
            <Skeleton className="h-24 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data.entries.length ? (
          <EmptyState title="No entries for these filters" />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {list.data.entries.map((e) => {
                const expanded = open === e._id;
                const actor =
                  e.actor.type === 'system'
                    ? 'System'
                    : (e.actor.name ??
                      e.actor.email ??
                      (e.actor.type === 'admin' ? 'Admin' : 'Staff'));
                return (
                  <li key={e._id}>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? null : e._id)}
                      className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block',
                            e.action === 'auth.login_failed' ||
                              e.action === 'auth.lockout'
                              ? 'text-absent'
                              : '',
                          )}
                        >
                          <span className="font-[560]">{actor}</span>{' '}
                          {(ACTION_LABEL[e.action] ?? e.action).toLowerCase()}
                          {e.entity.label ? (
                            <span className="text-muted">: {e.entity.label}</span>
                          ) : null}
                        </span>
                        <span className="text-sm text-muted tabular">
                          {formatDate(e.createdAt)} at {formatTime(e.createdAt)}
                        </span>
                      </span>
                      <ChevronDown
                        className={cn(
                          'mt-1 size-4 shrink-0 text-muted transition-transform',
                          expanded && 'rotate-180',
                        )}
                        aria-hidden
                      />
                    </button>
                    {expanded ? (
                      <div className="flex flex-col gap-3 bg-surface-2 px-5 py-4">
                        <ChangeTable before={e.before} after={e.after} />
                        {e.meta ? (
                          <p className="break-all text-xs text-muted">
                            Details: {show(e.meta)}
                          </p>
                        ) : null}
                        <p className="text-xs text-muted">
                          {e.actor.email ? `${e.actor.email}, ` : ''}
                          {e.ip ? `from ${e.ip}` : ''}
                        </p>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <Pagination meta={list.data.meta} onPage={setPage} />
          </>
        )}
      </Surface>
    </>
  );
};

// ======================= Settings =======================
interface Office {
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}
interface Settings {
  attendance: {
    clockInOpens: string;
    lateAfter: string;
    clockInCloses: string;
    absentJobAt: string;
    endsAt: string;
    week: DayMode[];
    overtimeMinMinutes: number;
    correctionWindowDays: number;
    penalties: { late: number; absent: number };
  };
  offices: Office[];
  clockIn: { method: ClockInMethod; networks: string[] };
  leave: {
    backdatableTypes: LeaveType[];
    maxBackdateDays: number;
    maxRequestDays: number;
    balancesStartYear: number;
  };
  // [3.7]
  helpdesk: {
    sla: Record<
      'urgent' | 'high' | 'normal' | 'low',
      { response: number; resolve: number }
    >;
    minSurveyResponses: number;
  };
  // [3.8]
  expenses: { receiptRequiredOver: number; maxAgeDays: number };
  // [Phase 4]
  security?: { require2faForAdmins: boolean };
  retention?: { candidateMonths: number; exitedYears: number };
  // [ID cards]
  idCard?: { returnAddress: string };
}

/** What the back of every ID card says [ID cards] */
const IdCardSection = ({ value }: { value: { returnAddress: string } }) => {
  const save = useSaveSection();
  const [address, setAddress] = useState(value.returnAddress);
  useEffect(() => setAddress(value.returnAddress), [value.returnAddress]);
  const tooShort = address.trim().length < 5;
  return (
    <Surface aria-labelledby="s-idcard">
      <SurfaceHeader id="s-idcard" title="ID cards">
        Printed on the back of every card. Cards printed before a change keep the old
        address.
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <Field
          label="If found, please return to"
          hint="Keep it short: it has to fit on the card (160 characters at most)."
          error={tooShort ? 'Enter the address' : undefined}
        >
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={160}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          )}
        </Field>
        <Button
          variant="primary"
          className="self-start"
          disabled={tooShort}
          loading={save.isPending}
          onClick={() => save.mutate({ idCard: { returnAddress: address.trim() } })}
        >
          Save card address
        </Button>
      </div>
    </Surface>
  );
};

/** How long personal data is kept (NDPA) [Phase 4] */
const RetentionSection = ({
  value,
}: {
  value: { candidateMonths: number; exitedYears: number };
}) => {
  const save = useSaveSection();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Surface aria-labelledby="s-retention">
      <SurfaceHeader id="s-retention" title="Keeping personal data">
        Check these with your lawyer or accountant. Payroll and tax records are usually
        kept for at least 6 years.
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Applicants not hired (months)"
            hint="Their details and CV are removed automatically this long after their last application closed."
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={60}
                value={v.candidateMonths}
                onChange={(e) =>
                  setV((s) => ({ ...s, candidateMonths: Number(e.target.value) }))
                }
              />
            )}
          </Field>
          <Field
            label="Former employees (years)"
            hint="Listed on the Privacy page for a super admin to anonymise after this long."
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={20}
                value={v.exitedYears}
                onChange={(e) =>
                  setV((s) => ({ ...s, exitedYears: Number(e.target.value) }))
                }
              />
            )}
          </Field>
        </div>
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() => save.mutate({ retention: v })}
        >
          Save retention rules
        </Button>
      </div>
    </Surface>
  );
};

/** Sign-in security [Phase 4] */
const SecuritySection = ({ value }: { value: { require2faForAdmins: boolean } }) => {
  const save = useSaveSection();
  const [on, setOn] = useState(value.require2faForAdmins);
  useEffect(() => setOn(value.require2faForAdmins), [value]);
  return (
    <Surface aria-labelledby="s-security">
      <SurfaceHeader id="s-security" title="Sign-in security">
        Admins without two-step sign-in are sent to set it up before they can use admin
        pages. Turn it on for your own account first.
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-adire"
            checked={on}
            onChange={(e) => setOn(e.target.checked)}
          />
          Require two-step sign-in for admin roles
        </label>
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() => save.mutate({ security: { require2faForAdmins: on } })}
        >
          Save sign-in rules
        </Button>
      </div>
    </Surface>
  );
};

/** Expense claim rules [3.8] */
const ExpensesSection = ({ value }: { value: Settings['expenses'] }) => {
  const save = useSaveSection();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Surface aria-labelledby="s-expenses">
      <SurfaceHeader id="s-expenses" title="Expense claims" />
      <div className="flex flex-col gap-5 p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field
            label="Receipt needed above (₦)"
            hint="0 means every expense needs a receipt."
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                value={v.receiptRequiredOver}
                onChange={(e) =>
                  setV((s) => ({ ...s, receiptRequiredOver: Number(e.target.value) }))
                }
              />
            )}
          </Field>
          <Field label="Oldest expense that can be claimed (days)">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={7}
                max={366}
                value={v.maxAgeDays}
                onChange={(e) =>
                  setV((s) => ({ ...s, maxAgeDays: Number(e.target.value) }))
                }
              />
            )}
          </Field>
        </div>
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() => save.mutate({ expenses: v })}
        >
          Save expense rules
        </Button>
      </div>
    </Surface>
  );
};

const useSaveSection = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Settings>) =>
      api.put<{ settings: Settings }>('/admin/settings', patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
      toast.success('Settings saved');
    },
    onError: (e) => toast.error(e.message, { duration: 8000 }),
  });
};

const AttendanceSection = ({ value }: { value: Settings['attendance'] }) => {
  const save = useSaveSection();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const set = (k: keyof Settings['attendance'], x: string | number) =>
    setV((s) => ({ ...s, [k]: x }));
  return (
    <Surface aria-labelledby="s-att">
      <SurfaceHeader id="s-att" title="Clock-in and penalties">
        Times are West Africa Time. Changes apply from the next clock-in.
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {(
            [
              ['clockInOpens', 'Clock-in opens'],
              ['lateAfter', 'Late from'],
              ['clockInCloses', 'Clock-in closes'],
              ['absentJobAt', 'Absences recorded at'],
              ['endsAt', 'Working day ends'],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  value={v[k] as string}
                  onChange={(e) => set(k, e.target.value)}
                />
              )}
            </Field>
          ))}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-[560]">Standard week</legend>
          <p className="text-sm text-muted">
            For everyone without a schedule. Departments and people can have their own
            under Working time.
          </p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 lg:grid-cols-7">
            {[1, 2, 3, 4, 5, 6, 0].map((i) => (
              <Field key={i} label={WEEKDAY_NAMES[i]}>
                {(p) => (
                  <Select
                    {...p}
                    value={v.week[i]}
                    onChange={(e) =>
                      setV((s) => ({
                        ...s,
                        week: s.week.map((d, j) =>
                          j === i ? (e.target.value as DayMode) : d,
                        ),
                      }))
                    }
                  >
                    <option value="office">Office</option>
                    <option value="remote">Remote</option>
                    <option value="off">Off</option>
                  </Select>
                )}
              </Field>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Overtime counts after (minutes)" hint="Past the end of the day">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                max={600}
                value={v.overtimeMinMinutes}
                onChange={(e) => set('overtimeMinMinutes', Number(e.target.value))}
              />
            )}
          </Field>
          <Field
            label="Fix requests allowed for (days)"
            hint="How far back staff can ask"
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={90}
                value={v.correctionWindowDays}
                onChange={(e) => set('correctionWindowDays', Number(e.target.value))}
              />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Late penalty (₦)">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                step={100}
                value={v.penalties.late}
                onChange={(e) =>
                  setV((s) => ({
                    ...s,
                    penalties: { ...s.penalties, late: Number(e.target.value) },
                  }))
                }
              />
            )}
          </Field>
          <Field label="Absence penalty (₦)">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                step={100}
                value={v.penalties.absent}
                onChange={(e) =>
                  setV((s) => ({
                    ...s,
                    penalties: { ...s.penalties, absent: Number(e.target.value) },
                  }))
                }
              />
            )}
          </Field>
        </div>
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() => save.mutate({ attendance: v })}
        >
          Save clock-in rules
        </Button>
      </div>
    </Surface>
  );
};

const CLOCK_IN_METHODS: Array<[ClockInMethod, string, string]> = [
  [
    'location',
    'Location',
    'The phone’s location must be inside an office area. Easy to set up, but location can be faked.',
  ],
  [
    'network',
    'Office Wi-Fi',
    'The phone must be on an office network (by IP address). Location isn’t used.',
  ],
  ['location_or_network', 'Location or office Wi-Fi', 'Either one is enough.'],
  [
    'location_and_network',
    'Location and office Wi-Fi',
    'Both are needed. The strictest option.',
  ],
];

const ClockInSection = ({ value }: { value: Settings['clockIn'] }) => {
  const save = useSaveSection();
  const [method, setMethod] = useState(value.method);
  const [networks, setNetworks] = useState(value.networks.join('\n'));
  useEffect(() => {
    setMethod(value.method);
    setNetworks(value.networks.join('\n'));
  }, [value]);
  const list = networks
    .split(/[\s,]+/)
    .map((n) => n.trim())
    .filter(Boolean);
  return (
    <Surface aria-labelledby="s-clockin">
      <SurfaceHeader id="s-clockin" title="How clock-in proves someone is at the office">
        Applies to office days. Remote days need nothing, and a reception kiosk code
        always counts.
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Method</legend>
          {CLOCK_IN_METHODS.map(([m, label, hint]) => (
            <label key={m} className="flex items-start gap-3 text-sm">
              <input
                type="radio"
                name="clock-in-method"
                className="mt-1 size-4 accent-adire"
                checked={method === m}
                onChange={() => setMethod(m)}
              />
              <span>
                <span className="font-[560]">{label}</span>
                <span className="block text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {method !== 'location' ? (
          <Field
            label="Office networks"
            hint="Public IP addresses or ranges, one per line, e.g. 102.89.1.10 or 102.89.1.0/24. Ask your internet provider for them."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={networks}
                onChange={(e) => setNetworks(e.target.value)}
              />
            )}
          </Field>
        ) : null}
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() =>
            save.mutate({
              clockIn: { method, networks: method === 'location' ? [] : list },
            })
          }
        >
          Save clock-in method
        </Button>
      </div>
    </Surface>
  );
};

const OfficesSection = ({ value }: { value: Office[] }) => {
  const save = useSaveSection();
  const [offices, setOffices] = useState(value);
  const [locating, setLocating] = useState<number | null>(null);
  useEffect(() => setOffices(value), [value]);
  const update = (i: number, patch: Partial<Office>) =>
    setOffices((os) => os.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const locate = (i: number) => {
    setLocating(i);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        update(i, {
          lat: Number(coords.latitude.toFixed(6)),
          lng: Number(coords.longitude.toFixed(6)),
        });
        setLocating(null);
        toast.success(
          `Location set (accurate to about ${Math.round(coords.accuracy)} m)`,
        );
      },
      () => {
        setLocating(null);
        toast.error(
          "Your location couldn't be read. Allow location access, or type the coordinates.",
        );
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  return (
    <Surface aria-labelledby="s-off">
      <SurfaceHeader id="s-off" title="Office locations">
        Staff can clock in within the radius of any office. Stand in the office and use
        your location to set it.
      </SurfaceHeader>
      <ul className="divide-y divide-line">
        {offices.map((o, i) => (
          <li
            key={i}
            className="grid gap-3 p-5 sm:grid-cols-[1.4fr_1fr_1fr_0.8fr_auto] sm:items-end"
          >
            <Field label="Name">
              {(p) => (
                <Input
                  {...p}
                  value={o.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                />
              )}
            </Field>
            <Field label="Latitude">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  step="0.000001"
                  value={o.lat}
                  onChange={(e) => update(i, { lat: Number(e.target.value) })}
                />
              )}
            </Field>
            <Field label="Longitude">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  step="0.000001"
                  value={o.lng}
                  onChange={(e) => update(i, { lng: Number(e.target.value) })}
                />
              )}
            </Field>
            <Field label="Radius (m)">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={50}
                  step={50}
                  value={o.radiusMeters}
                  onChange={(e) => update(i, { radiusMeters: Number(e.target.value) })}
                />
              )}
            </Field>
            <div className="flex gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Use my location for ${o.name || 'this office'}`}
                loading={locating === i}
                onClick={() => locate(i)}
              >
                {locating === i ? null : <LocateFixed />}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove ${o.name || 'this office'}`}
                disabled={offices.length === 1}
                onClick={() => setOffices((os) => os.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 border-t border-line p-5">
        <Button
          onClick={() =>
            setOffices((os) => [
              ...os,
              { name: `Office ${os.length + 1}`, lat: 0, lng: 0, radiusMeters: 500 },
            ])
          }
        >
          <Plus />
          Add office
        </Button>
        <Button
          variant="primary"
          loading={save.isPending}
          onClick={() => save.mutate({ offices })}
        >
          Save offices
        </Button>
      </div>
    </Surface>
  );
};

const LeaveSection = ({ value }: { value: Settings['leave'] }) => {
  const save = useSaveSection();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Surface aria-labelledby="s-leave">
      <SurfaceHeader id="s-leave" title="Leave rules">
        Entitlements, carry-over and which types can be requested afterwards are set per
        type under{' '}
        <Link
          to="/admin/leaves?tab=types"
          className="text-adire underline underline-offset-2"
        >
          Leave → Leave types
        </Link>
        .
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Up to how many days back"
            hint="For types that can be requested afterwards"
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                max={90}
                value={v.maxBackdateDays}
                onChange={(e) =>
                  setV((s) => ({ ...s, maxBackdateDays: Number(e.target.value) }))
                }
              />
            )}
          </Field>
          <Field label="Longest single request (days)">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={365}
                value={v.maxRequestDays}
                onChange={(e) =>
                  setV((s) => ({ ...s, maxRequestDays: Number(e.target.value) }))
                }
              />
            )}
          </Field>
          <Field
            label="Balances start from"
            hint="Year leave started being tracked here. Enter earlier carry-over as an adjustment."
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={2000}
                max={2100}
                value={v.balancesStartYear}
                onChange={(e) =>
                  setV((s) => ({ ...s, balancesStartYear: Number(e.target.value) }))
                }
              />
            )}
          </Field>
        </div>
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() => save.mutate({ leave: v })}
        >
          Save leave rules
        </Button>
      </div>
    </Surface>
  );
};

/** Help desk deadlines by priority and the survey privacy threshold [3.7] */
const HelpdeskSection = ({ value }: { value: Settings['helpdesk'] }) => {
  const save = useSaveSection();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const levels = [
    ['urgent', 'Urgent'],
    ['high', 'High'],
    ['normal', 'Normal'],
    ['low', 'Low'],
  ] as const;
  const setHours = (
    level: (typeof levels)[number][0],
    key: 'response' | 'resolve',
    n: number,
  ) => setV((s) => ({ ...s, sla: { ...s.sla, [level]: { ...s.sla[level], [key]: n } } }));
  return (
    <Surface aria-labelledby="s-helpdesk">
      <SurfaceHeader id="s-helpdesk" title="Help desk and surveys">
        Hours to the first reply and to resolution, counted from when a ticket is raised
        (calendar hours, including nights and weekends).
      </SurfaceHeader>
      <div className="flex flex-col gap-5 p-5">
        <div className="overflow-x-auto">
          <table className="w-full max-w-xl text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-2 font-normal">Priority</th>
                <th className="py-2 font-normal">Reply within (hours)</th>
                <th className="py-2 font-normal">Resolve within (hours)</th>
              </tr>
            </thead>
            <tbody>
              {levels.map(([level, label]) => (
                <tr key={level}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                    {label}
                  </th>
                  {(['response', 'resolve'] as const).map((k) => (
                    <td key={k} className="py-1.5 pr-3">
                      <Input
                        aria-label={`${label}: ${k === 'response' ? 'reply within' : 'resolve within'} hours`}
                        type="number"
                        min={k === 'response' ? 0.25 : 0.5}
                        step={0.25}
                        className="w-28"
                        value={v.sla[level][k]}
                        onChange={(e) => setHours(level, k, Number(e.target.value))}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Field
          label="Fewest answers before survey results show"
          hint="Applies to the whole survey and to each department, so no one can be singled out. At least 3."
          className="max-w-sm"
        >
          {(p) => (
            <Input
              {...p}
              type="number"
              min={3}
              max={50}
              className="w-28"
              value={v.minSurveyResponses}
              onChange={(e) =>
                setV((s) => ({ ...s, minSurveyResponses: Number(e.target.value) }))
              }
            />
          )}
        </Field>
        <Button
          variant="primary"
          className="self-start"
          loading={save.isPending}
          onClick={() => save.mutate({ helpdesk: v })}
        >
          Save help desk and survey rules
        </Button>
      </div>
    </Surface>
  );
};

export const SettingsPage = () => {
  const settings = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: async () =>
      (await api.get<{ settings: Settings }>('/admin/settings')).settings,
  });
  return (
    <>
      <PageHeader
        title="Settings"
        description="Company rules the system applies automatically. Every change is recorded in the audit log."
      />
      {settings.isPending ? (
        <Skeleton className="h-80 w-full" />
      ) : settings.isError ? (
        <ErrorNote error={settings.error} onRetry={() => settings.refetch()} />
      ) : (
        <div className="flex flex-col gap-6">
          <AttendanceSection value={settings.data.attendance} />
          <ClockInSection value={settings.data.clockIn} />
          <OfficesSection value={settings.data.offices} />
          <LeaveSection value={settings.data.leave} />
          {settings.data.helpdesk ? (
            <HelpdeskSection value={settings.data.helpdesk} />
          ) : null}
          {settings.data.expenses ? (
            <ExpensesSection value={settings.data.expenses} />
          ) : null}
          {settings.data.security ? (
            <SecuritySection value={settings.data.security} />
          ) : null}
          {settings.data.retention ? (
            <RetentionSection value={settings.data.retention} />
          ) : null}
          {settings.data.idCard ? <IdCardSection value={settings.data.idCard} /> : null}
        </div>
      )}
    </>
  );
};
