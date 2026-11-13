import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Download, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
} from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { PageHeader, Tab, Tabs, TabsContent, TabsList } from '@/components/ui/page';
import { formatDate, formatNaira, formatWorkDate, plural } from '@/lib/format';
import { can, useSession } from '@/features/auth/session';
import { downloadBlob } from '@/features/admin/hooks';
import { usePeopleAndDepartments } from '@/features/hiring/hooks';
import { BarList, ColumnChart, LineChart } from './charts';
import {
  axisMonth,
  longMonth,
  useDepartmentReport,
  useHrReport,
  useMyDepartments,
  useSchedules,
  type AttendanceMonth,
  type LeaveRow,
  type Schedule,
} from './hooks';

const pctText = (n: number | null | undefined) => (n == null ? '—' : `${n}%`);
const label = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const millions = (n: number) =>
  n >= 1e6 ? `₦${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}m` : `₦${Math.round(n / 1000)}k`;

const Tile = ({
  name,
  value,
  note,
}: {
  name: string;
  value: string | number;
  note?: string;
}) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-sm text-muted">{name}</span>
    <span className="text-2xl font-bold tabular">{value}</span>
    {note ? <span className="text-xs text-muted">{note}</span> : null}
  </div>
);

const Exports = ({
  url,
  months,
  name,
}: {
  url: string;
  months: number;
  name: string;
}) => {
  const get = async (format: 'xlsx' | 'pdf') => {
    try {
      const blob = await api.blob(url, { format, months });
      downloadBlob(blob, `${name} ${new Date().toISOString().slice(0, 10)}.${format}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <>
      <Button onClick={() => get('xlsx')}>
        <Download />
        Excel
      </Button>
      <Button onClick={() => get('pdf')}>
        <Download />
        PDF
      </Button>
    </>
  );
};

const Period = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) => (
  <Select
    aria-label="Period"
    className="w-40"
    value={value}
    onChange={(e) => onChange(Number(e.target.value))}
  >
    <option value={3}>Last 3 months</option>
    <option value={6}>Last 6 months</option>
    <option value={12}>Last 12 months</option>
    <option value={24}>Last 24 months</option>
  </Select>
);

const AttendanceCharts = ({
  data,
  crossYear,
}: {
  data: AttendanceMonth[];
  crossYear: boolean;
}) => (
  <div className="grid gap-6 lg:grid-cols-2">
    <Surface className="p-5">
      <ColumnChart
        title="Attendance rate"
        summary="Days attended out of working days, leave excluded"
        points={data.map((m, i) => ({
          label: axisMonth(m.month, i, crossYear),
          full: longMonth(m.month),
          value: m.attendanceRate,
          display: pctText(m.attendanceRate),
        }))}
        format={(n) => `${Math.round(n)}%`}
        max={100}
        valueHeader="Attendance"
      />
    </Surface>
    <Surface className="p-5">
      <ColumnChart
        title="Punctuality"
        summary="Of days attended, on time"
        points={data.map((m, i) => ({
          label: axisMonth(m.month, i, crossYear),
          full: longMonth(m.month),
          value: m.punctuality,
          display: pctText(m.punctuality),
        }))}
        format={(n) => `${Math.round(n)}%`}
        max={100}
        valueHeader="On time"
      />
    </Surface>
  </div>
);

const LeaveTable = ({ rows, year }: { rows: LeaveRow[]; year: number }) => (
  <Surface>
    <SurfaceHeader title={`Leave used in ${year}`} />
    {rows.length ? (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-line text-left text-muted">
              <th className="px-5 py-2 font-normal">Leave type</th>
              <th className="px-3 py-2 text-right font-normal">Credited</th>
              <th className="px-3 py-2 text-right font-normal">Used</th>
              <th className="w-1/3 px-5 py-2 font-normal">Used of credited</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.leaveType}>
                <td className="px-5 py-2.5">{label(r.leaveType)}</td>
                <td className="px-3 py-2.5 text-right tabular">{r.credited}</td>
                <td className="px-3 py-2.5 text-right tabular">{r.used}</td>
                <td className="px-5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.06]"
                      aria-hidden
                    >
                      <span
                        className="block h-full rounded-full bg-adire"
                        style={{ width: `${Math.min(r.utilisation ?? 0, 100)}%` }}
                      />
                    </span>
                    <span className="w-12 text-right tabular">
                      {pctText(r.utilisation)}
                    </span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <p className="px-5 pb-5 text-sm text-muted">No leave recorded this year.</p>
    )}
  </Surface>
);

// ======================= HR =======================

export const HrAnalyticsPage = () => {
  const session = useSession().data;
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  return (
    <>
      <PageHeader
        title="Reports"
        description="People, attendance, leave and pay across the company, and reports sent by email."
      />
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams(v === 'overview' ? {} : { tab: v }, { replace: true })
        }
      >
        <TabsList>
          <Tab value="overview">Company</Tab>
          <Tab value="departments">Departments</Tab>
          <Tab value="schedules">Scheduled emails</Tab>
        </TabsList>
        <TabsContent value="overview">
          <HrOverview showPay={can(session, 'payroll:read')} />
        </TabsContent>
        <TabsContent value="departments">
          <DepartmentPicker />
        </TabsContent>
        <TabsContent value="schedules">
          <SchedulesTab />
        </TabsContent>
      </Tabs>
    </>
  );
};

const HrOverview = ({ showPay }: { showPay: boolean }) => {
  const [months, setMonths] = useState(12);
  const q = useHrReport(months);
  if (q.isPending) return <Skeleton className="h-96 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const crossYear = d.months[0].slice(0, 4) !== d.months[d.months.length - 1].slice(0, 4);
  const lastAtt = [...d.attendance].reverse().find((m) => m.attendanceRate != null);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Period value={months} onChange={setMonths} />
        <div className="flex gap-2">
          <Exports url="/analytics/hr/export" months={months} name="HR report" />
        </div>
      </div>
      <Surface className="grid grid-cols-2 gap-5 p-5 md:grid-cols-4">
        <Tile
          name="People"
          value={d.snapshot.headcount}
          note={`${d.snapshot.onProbation} on probation`}
        />
        <Tile
          name="Turnover"
          value={pctText(d.turnover.rate)}
          note={`${plural(d.turnover.exits, 'person', 'people')} left in ${months} months`}
        />
        <Tile
          name="Attendance"
          value={pctText(lastAtt?.attendanceRate)}
          note={lastAtt ? longMonth(lastAtt.month) : undefined}
        />
        <Tile name="Average time here" value={`${d.snapshot.averageTenureYears} yrs`} />
      </Surface>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Surface className="p-5">
          <LineChart
            title="Headcount"
            summary="People employed at the end of each month"
            points={d.people.map((m, i) => ({
              label: axisMonth(m.month, i, crossYear),
              full: longMonth(m.month),
              value: m.headcount,
            }))}
            valueHeader="People"
          />
        </Surface>
        <Surface className="p-5">
          <h3 className="mb-3 font-[560]">By department</h3>
          <BarList
            label="Headcount by department"
            items={d.snapshot.byDepartment.map((x) => ({ name: x.name, value: x.count }))}
          />
        </Surface>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Surface className="p-5">
          <ColumnChart
            title="Joined"
            points={d.people.map((m, i) => ({
              label: axisMonth(m.month, i, crossYear),
              full: longMonth(m.month),
              value: m.hires,
            }))}
            valueHeader="People"
          />
        </Surface>
        <Surface className="p-5">
          <ColumnChart
            title="Left"
            summary={`${d.people.reduce((s, m) => s + m.voluntaryExits, 0)} of ${d.turnover.exits} chose to leave`}
            points={d.people.map((m, i) => ({
              label: axisMonth(m.month, i, crossYear),
              full: longMonth(m.month),
              value: m.exits,
            }))}
            valueHeader="People"
          />
        </Surface>
      </div>

      <AttendanceCharts data={d.attendance} crossYear={crossYear} />

      {showPay && d.payroll ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Surface className="p-5">
            <ColumnChart
              title="Payroll cost"
              summary="Gross pay plus employer pension and NSITF"
              points={d.payroll.map((m, i) => ({
                label: axisMonth(m.month, i, crossYear),
                full: longMonth(m.month),
                value: m.status ? m.employerCost : null,
                display: formatNaira(m.employerCost),
                provisional: Boolean(m.status) && !m.final,
              }))}
              format={millions}
              valueHeader="Employer cost"
              note={
                d.payroll.some((m) => m.status && !m.final)
                  ? 'Outlined months are drafts and can still change.'
                  : undefined
              }
            />
          </Surface>
          <Surface className="p-5">
            <ColumnChart
              title="Net pay"
              summary="Paid to staff after tax and deductions"
              points={d.payroll.map((m, i) => ({
                label: axisMonth(m.month, i, crossYear),
                full: longMonth(m.month),
                value: m.status ? m.net : null,
                display: formatNaira(m.net),
                provisional: Boolean(m.status) && !m.final,
              }))}
              format={millions}
              valueHeader="Net pay"
            />
          </Surface>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <LeaveTable rows={d.leave} year={d.year} />
        <Surface>
          <SurfaceHeader title="Probation ending in 30 days" />
          {d.snapshot.probationEndingSoon.length ? (
            <ul className="divide-y divide-line">
              {d.snapshot.probationEndingSoon.map((p) => (
                <li key={p._id} className="flex justify-between gap-3 px-5 py-3 text-sm">
                  <Link to={`/admin/staff/${p._id}`} className="hover:underline">
                    {p.name}
                  </Link>
                  <span className="text-muted">{formatWorkDate(p.date)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-5 text-sm text-muted">None.</p>
          )}
        </Surface>
      </div>
    </div>
  );
};

// ======================= departments =======================

const DepartmentPicker = () => {
  const q = useMyDepartments();
  if (q.isPending) return <Skeleton className="h-24 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  return (
    <Surface>
      {q.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.map((d) => (
            <li key={d._id}>
              <Link
                to={`/reports/departments/${d._id}`}
                className="flex items-center justify-between px-5 py-3.5 hover:bg-surface-2"
              >
                <span className="font-[560]">{d.name}</span>
                <span className="text-sm text-adire">Open dashboard</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No departments yet" />
      )}
    </Surface>
  );
};

/** Team leads: straight to the department they lead. */
export const MyTeamReport = () => {
  const q = useMyDepartments();
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (q.data.length === 1)
    return <Navigate to={`/reports/departments/${q.data[0]._id}`} replace />;
  return (
    <>
      <PageHeader title="Team report" />
      <DepartmentPicker />
    </>
  );
};

const TODAY_TONE: Record<string, 'ontime' | 'late' | 'absent' | 'leave' | 'neutral'> = {
  present: 'ontime',
  late: 'late',
  absent: 'absent',
  leave: 'leave',
};
const TODAY_LABEL: Record<string, string> = {
  present: 'In',
  late: 'Late',
  absent: 'Absent',
  leave: 'On leave',
  weekend: 'Rest day',
};

export const DepartmentReportPage = () => {
  const { id = '' } = useParams();
  const session = useSession().data;
  const [months, setMonths] = useState(6);
  const q = useDepartmentReport(id, months);
  if (q.isPending) return <Skeleton className="h-96 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const crossYear = d.months[0].slice(0, 4) !== d.months[d.months.length - 1].slice(0, 4);
  return (
    <>
      <PageHeader
        back={
          can(session, 'reports:read') ? (
            <Link
              to="/admin/analytics?tab=departments"
              className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
            >
              <ChevronLeft className="size-4" />
              Departments
            </Link>
          ) : undefined
        }
        title={`${d.department.name}: team report`}
        description={`${plural(d.snapshot.headcount, 'person', 'people')}${d.department.teamLead?.name ? ` · led by ${d.department.teamLead.name}` : ''}`}
        actions={
          <>
            <Period value={months} onChange={setMonths} />
            <Exports
              url={`/analytics/departments/${id}/export`}
              months={months}
              name={`${d.department.name} report`}
            />
          </>
        }
      />
      <div className="flex flex-col gap-6">
        <Surface className="grid grid-cols-2 gap-5 p-5 md:grid-cols-5">
          <Tile
            name="In today"
            value={d.today.present + d.today.late}
            note={`${d.today.late} late`}
          />
          <Tile name="Absent today" value={d.today.absent} />
          <Tile name="On leave today" value={d.today.leave} />
          <Tile
            name="Open tasks"
            value={d.tasks.open}
            note={`${d.tasks.overdue} overdue`}
          />
          <Tile name="Tasks done this month" value={d.tasks.completedThisMonth} />
        </Surface>
        <AttendanceCharts data={d.attendance} crossYear={crossYear} />
        <Surface>
          <SurfaceHeader title="People this month" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-line text-left text-muted">
                  <th className="px-5 py-2 font-normal">Name</th>
                  <th className="px-3 py-2 font-normal">Today</th>
                  <th className="px-3 py-2 text-right font-normal">Attendance</th>
                  <th className="px-3 py-2 text-right font-normal">Late</th>
                  <th className="px-3 py-2 text-right font-normal">Absent</th>
                  <th className="px-3 py-2 text-right font-normal">Leave this year</th>
                  <th className="px-3 py-2 text-right font-normal">Open tasks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.people.map((p) => (
                  <tr key={p._id}>
                    <td className="px-5 py-2.5">
                      {p.name}
                      {p.jobTitle ? (
                        <span className="block text-xs text-muted">{p.jobTitle}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      {p.today ? (
                        <Badge tone={TODAY_TONE[p.today] ?? 'neutral'}>
                          {TODAY_LABEL[p.today] ?? p.today}
                        </Badge>
                      ) : (
                        <span className="text-muted">Not in yet</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular">
                      {pctText(p.attendanceRate)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular">{p.late}</td>
                    <td className="px-3 py-2.5 text-right tabular">{p.absent}</td>
                    <td className="px-3 py-2.5 text-right tabular">
                      {p.leaveDaysThisYear} days
                    </td>
                    <td className="px-3 py-2.5 text-right tabular">
                      {p.openTasks}
                      {p.overdueTasks ? (
                        <span className="text-absent"> ({p.overdueTasks} late)</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <LeaveTable rows={d.leave} year={d.year} />
          <Surface>
            <SurfaceHeader title="Away this week" />
            {d.onLeave.length ? (
              <ul className="divide-y divide-line">
                {d.onLeave.map((l, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"
                  >
                    <span>
                      {l.name} <span className="text-muted">· {label(l.leaveType)}</span>
                    </span>
                    <span className="text-muted">
                      {formatWorkDate(l.startDate)} to {formatWorkDate(l.endDate)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-5 text-sm text-muted">
                No one is on leave this week.
              </p>
            )}
          </Surface>
        </div>
      </div>
    </>
  );
};

// ======================= scheduled emails =======================

const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const SchedulesTab = () => {
  const q = useSchedules();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Schedule | 'new' | null>(null);
  const [stopping, setStopping] = useState<Schedule | null>(null);
  const mutate = useMutation({
    mutationFn: ({ id, what }: { id: string; what: 'send' | 'stop' }) =>
      api.post<{ people?: number }>(`/analytics/schedules/${id}/${what}`),
    onSuccess: (r, v) => {
      qc.invalidateQueries({ queryKey: ['analytics', 'schedules'] });
      toast.success(
        v.what === 'send'
          ? `Sent to ${plural(r.people ?? 0, 'person', 'people')}`
          : 'Stopped',
      );
      setStopping(null);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Surface>
      <SurfaceHeader
        title="Scheduled emails"
        action={
          <Button size="sm" variant="primary" onClick={() => setEditing('new')}>
            <Plus />
            New schedule
          </Button>
        }
      />
      <p className="px-5 pb-3 text-sm text-muted">
        Reports are emailed at 07:00 Lagos time on the day you choose. Only people allowed
        to see a report can receive it; pay figures are included only when everyone on the
        list can see pay.
      </p>
      {q.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.map((s) => (
            <li
              key={s._id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-[560]">{s.name}</span>
                <span className="text-sm text-muted">
                  {s.report === 'hr'
                    ? 'Company report'
                    : `${s.department?.name} team report`}{' '}
                  ·{' '}
                  {s.frequency === 'weekly'
                    ? `every ${WEEKDAYS[s.weekday - 1]}`
                    : `on day ${s.monthDay} of each month`}{' '}
                  · {s.format === 'pdf' ? 'PDF' : 'Excel'} · to{' '}
                  {s.recipients.map((r) => r.name).join(', ')}
                </span>
                <span className="text-xs text-muted">
                  {s.lastSentAt
                    ? `Last sent ${formatDate(s.lastSentAt)}`
                    : 'Not sent yet'}
                </span>
              </div>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  loading={
                    mutate.isPending &&
                    mutate.variables?.id === s._id &&
                    mutate.variables.what === 'send'
                  }
                  onClick={() => mutate.mutate({ id: s._id, what: 'send' })}
                >
                  Send now
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted"
                  onClick={() => setStopping(s)}
                >
                  Stop
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No scheduled reports">
          Send the company or a team report by email every week or month.
        </EmptyState>
      )}
      {editing ? (
        <ScheduleDialog
          schedule={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {stopping ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setStopping(null)}
          title={`Stop "${stopping.name}"?`}
          description="No more emails are sent. You can create it again any time."
          confirmLabel="Stop schedule"
          danger
          loading={mutate.isPending}
          onConfirm={() => mutate.mutate({ id: stopping._id, what: 'stop' })}
        />
      ) : null}
    </Surface>
  );
};

const ScheduleDialog = ({
  schedule,
  onClose,
}: {
  schedule: Schedule | null;
  onClose: () => void;
}) => {
  const { people, departments } = usePeopleAndDepartments();
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: schedule?.name ?? '',
    report: schedule?.report ?? ('hr' as 'hr' | 'department'),
    department: schedule?.department?._id ?? '',
    frequency: schedule?.frequency ?? ('weekly' as 'weekly' | 'monthly'),
    weekday: schedule?.weekday ?? 1,
    monthDay: schedule?.monthDay ?? 1,
    months: schedule?.months ?? 6,
    format: schedule?.format ?? ('xlsx' as 'xlsx' | 'pdf'),
    recipients: schedule?.recipients.map((r) => r._id) ?? ([] as string[]),
  });
  const [pick, setPick] = useState('');
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, department: f.report === 'department' ? f.department : null };
      return schedule
        ? api.put(`/analytics/schedules/${schedule._id}`, body)
        : api.post('/analytics/schedules', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['analytics', 'schedules'] });
      toast.success('Saved');
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ready =
    f.name.trim() && f.recipients.length && (f.report === 'hr' || f.department);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={schedule ? 'Edit schedule' : 'New scheduled report'}
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!ready}
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2">
            {(p) => (
              <Input
                {...p}
                value={f.name}
                placeholder="Weekly HR summary"
                onChange={(e) => set({ name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Report">
            {(p) => (
              <Select
                {...p}
                value={f.report}
                onChange={(e) => set({ report: e.target.value as 'hr' | 'department' })}
              >
                <option value="hr">Company report</option>
                <option value="department">One department</option>
              </Select>
            )}
          </Field>
          {f.report === 'department' ? (
            <Field label="Department">
              {(p) => (
                <Select
                  {...p}
                  value={f.department}
                  onChange={(e) => set({ department: e.target.value })}
                >
                  <option value="">Choose</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : (
            <span />
          )}
          <Field label="How often">
            {(p) => (
              <Select
                {...p}
                value={f.frequency}
                onChange={(e) =>
                  set({ frequency: e.target.value as 'weekly' | 'monthly' })
                }
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </Select>
            )}
          </Field>
          {f.frequency === 'weekly' ? (
            <Field label="On">
              {(p) => (
                <Select
                  {...p}
                  value={f.weekday}
                  onChange={(e) => set({ weekday: Number(e.target.value) })}
                >
                  {WEEKDAYS.map((w, i) => (
                    <option key={w} value={i + 1}>
                      {w}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : (
            <Field label="Day of the month">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  max={28}
                  value={f.monthDay}
                  onChange={(e) => set({ monthDay: Number(e.target.value) })}
                />
              )}
            </Field>
          )}
          <Field label="Covers">
            {(p) => (
              <Select
                {...p}
                value={f.months}
                onChange={(e) => set({ months: Number(e.target.value) })}
              >
                {[3, 6, 12].map((n) => (
                  <option key={n} value={n}>
                    Last {n} months
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="As">
            {(p) => (
              <Select
                {...p}
                value={f.format}
                onChange={(e) => set({ format: e.target.value as 'xlsx' | 'pdf' })}
              >
                <option value="xlsx">Excel</option>
                <option value="pdf">PDF</option>
              </Select>
            )}
          </Field>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <div className="flex items-end gap-2">
              <Field
                label="Send to"
                className="flex-1"
                hint="HR, finance or the department’s team lead."
              >
                {(p) => (
                  <Select {...p} value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">Choose someone</option>
                    {people
                      .filter((x) => !f.recipients.includes(x._id))
                      .map((x) => (
                        <option key={x._id} value={x._id}>
                          {x.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
              <Button
                disabled={!pick}
                onClick={() => {
                  set({ recipients: [...f.recipients, pick] });
                  setPick('');
                }}
              >
                Add
              </Button>
            </div>
            <ul className="flex flex-wrap gap-2">
              {f.recipients.map((id) => (
                <li
                  key={id}
                  className="flex items-center gap-1 rounded-full bg-ink/[0.06] py-1 pl-3 pr-1 text-sm"
                >
                  {people.find((p) => p._id === id)?.name ??
                    schedule?.recipients.find((r) => r._id === id)?.name}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Remove"
                    onClick={() =>
                      set({ recipients: f.recipients.filter((x) => x !== id) })
                    }
                  >
                    ×
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
