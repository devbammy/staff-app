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
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import {
  Avatar,
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import {
  DataTable,
  DetailList,
  FilterBar,
  MonthPicker,
  PageHeader,
  Pagination,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import {
  daysBetween,
  formatRange,
  formatWhen,
  formatWorkDate,
  lagosNow,
  plural,
} from '@/lib/format';
import type { Leave, LeavePolicy, PageMeta } from '@/lib/types';
import {
  daysLabel,
  formatDays,
  LEDGER_LABEL,
  STAGE_TEXT,
  type OverviewRow,
  useAllLeavePolicies,
  useBalanceOverview,
  useLedger,
  useLeaveQueue,
} from '@/features/leave/hooks';
import { LeaveApprovals } from '@/features/leave/LeaveApprovals';
import { LeaveCalendar } from '@/features/leave/LeaveCalendar';
import { useDepartments } from './hooks';

const who = (l: Leave) => (typeof l.staff === 'object' && l.staff ? l.staff : null);
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// ===================== one request =====================

const LeaveSheet = ({
  leave,
  typeName,
  onClose,
}: {
  leave: Leave;
  typeName: string;
  onClose: () => void;
}) => {
  const qc = useQueryClient();
  const today = lagosNow().dateKey;
  const [returnDate, setReturnDate] = useState('');
  const inProgress =
    leave.status === 'approved' &&
    leave.startDate.slice(0, 10) <= today &&
    leave.endDate.slice(0, 10) >= today;
  const recall = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>(`/leave/${leave._id}/recall`, { returnDate }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      qc.invalidateQueries({ queryKey: ['leave'] });
      toast.success(r.message);
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const p = who(leave);
  const openDoc = async () => {
    try {
      const { url } = await api.get<{ url: string }>(`/leave/${leave._id}/attachment`);
      window.location.assign(url);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${p?.name ?? 'Staff'}: ${typeName.toLowerCase()}`}
        description={p?.department?.name ?? undefined}
      >
        <div className="flex flex-col gap-5">
          <DetailList
            items={[
              [
                'Status',
                leave.status === 'pending' && leave.stage ? (
                  <Badge key="s" tone="late">
                    {STAGE_TEXT[leave.stage]}
                  </Badge>
                ) : (
                  <StatusBadge key="s" status={leave.status} />
                ),
              ],
              [
                'Dates',
                `${formatRange(leave.startDate, leave.endDate)} (${leave.days != null ? daysLabel(leave.days) : plural(daysBetween(leave.startDate, leave.endDate), 'day')})`,
              ],
              ...(leave.originalEndDate
                ? ([
                    [
                      'Ended early',
                      `Was to end ${formatWorkDate(leave.originalEndDate)}`,
                    ],
                  ] as Array<[string, string]>)
                : []),
              ['Requested', formatWhen(leave.createdAt)],
              ...(leave.approvals ?? []).map(
                (a) =>
                  [
                    a.level === 'manager' ? 'Team lead' : 'HR',
                    `${a.decision === 'approved' ? 'Approved' : 'Rejected'} by ${a.by?.name ?? '—'}, ${formatWhen(a.at)}${a.note ? `: “${a.note}”` : ''}`,
                  ] as [string, string],
              ),
            ]}
          />
          {leave.reason ? (
            <div>
              <h3 className="mb-1 text-sm font-[560]">Reason</h3>
              <p className="whitespace-pre-line">{leave.reason}</p>
            </div>
          ) : null}
          {leave.attachment ? (
            <Button className="self-start" onClick={openDoc}>
              Open the supporting document
            </Button>
          ) : null}
          {inProgress ? (
            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <h3 className="font-[560]">End this leave early</h3>
              <p className="text-sm text-muted">
                For a recall or an early return. Unused days go back to their balance.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Back at work on" className="min-w-44">
                  {(f) => (
                    <Input
                      {...f}
                      type="date"
                      min={leave.startDate.slice(0, 10)}
                      max={leave.endDate.slice(0, 10)}
                      value={returnDate}
                      onChange={(e) => setReturnDate(e.target.value)}
                    />
                  )}
                </Field>
                <Button
                  disabled={!returnDate}
                  loading={recall.isPending}
                  onClick={() => recall.mutate()}
                >
                  End leave early
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const AllRequests = ({ typeName }: { typeName: (code: string) => string }) => {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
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
      <FilterBar>
        <Field label="Show">
          {(p) => (
            <Select
              {...p}
              value={status}
              className="w-44"
              onChange={(e) => (setStatus(e.target.value), setPage(1))}
            >
              <option value="">Everything</option>
              <option value="pending">Waiting</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          )}
        </Field>
      </FilterBar>
      <Surface>
        {list.isPending ? (
          <Skeleton className="m-5 h-12" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data.leaves.length ? (
          <EmptyState title="Nothing here" />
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
                          <span className="font-normal">
                            {typeName(l.leaveType).toLowerCase()}
                          </span>
                        </span>
                        <span className="text-sm text-muted tabular">
                          {formatRange(l.startDate, l.endDate)} (
                          {l.days != null
                            ? daysLabel(l.days)
                            : plural(daysBetween(l.startDate, l.endDate), 'day')}
                          ){p?.department?.name ? `, ${p.department.name}` : ''}
                        </span>
                      </span>
                      {l.status === 'pending' && l.stage ? (
                        <Badge tone="late">
                          {l.stage === 'manager' ? 'Team lead' : 'HR'}
                        </Badge>
                      ) : (
                        <StatusBadge status={l.status} />
                      )}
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
          typeName={typeName(open.leaveType)}
          onClose={() => {
            setOpen(null);
            if (focus) {
              const next = new URLSearchParams(params);
              next.delete('focus');
              setParams(next, { replace: true });
            }
          }}
        />
      ) : null}
    </>
  );
};

// ===================== balances =====================

const PersonLedger = ({
  row,
  type,
  year,
  canAdjust,
  onClose,
}: {
  row: OverviewRow;
  type: LeavePolicy;
  year: number;
  canAdjust: boolean;
  onClose: () => void;
}) => {
  const qc = useQueryClient();
  const ledger = useLedger(row.staff._id, type.code, year);
  const [days, setDays] = useState('');
  const [note, setNote] = useState('');
  const adjust = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>(`/leave/balances/${row.staff._id}/adjust`, {
        leaveType: type.code,
        days: Number(days),
        note,
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['leave'] });
      toast.success(r.message);
      setDays('');
      setNote('');
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${row.staff.name}: ${type.name.toLowerCase()}`}
        description={`${year}. ${formatDays(row.available)} days available.`}
      >
        <div className="flex flex-col gap-5">
          {ledger.isPending ? (
            <Skeleton className="h-24" />
          ) : ledger.isError ? (
            <ErrorNote error={ledger.error} />
          ) : (
            <ul className="divide-y divide-line rounded-control border border-line text-sm">
              {ledger.data.map((e) => (
                <li
                  key={e._id}
                  className="flex items-baseline justify-between gap-3 px-3 py-2"
                >
                  <span>
                    {LEDGER_LABEL[e.kind]}
                    <span className="text-muted"> {formatWorkDate(e.date)}</span>
                    {e.note ? <span className="block text-muted">{e.note}</span> : null}
                  </span>
                  <span
                    className={`tabular ${e.days < 0 ? 'text-absent' : 'text-ontime'}`}
                  >
                    {e.days > 0 ? '+' : ''}
                    {formatDays(e.days)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canAdjust ? (
            <form
              className="flex flex-col gap-3 border-t border-line pt-5"
              onSubmit={(e) => {
                e.preventDefault();
                adjust.mutate();
              }}
            >
              <h3 className="font-[560]">Adjust</h3>
              <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
                <Field label="Days" hint="Use a minus to take away">
                  {(f) => (
                    <Input
                      {...f}
                      inputMode="decimal"
                      value={days}
                      onChange={(e) => setDays(e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Why">
                  {(f) => (
                    <Input
                      {...f}
                      value={note}
                      placeholder="e.g. Worked the Easter weekend"
                      onChange={(e) => setNote(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <Button
                type="submit"
                className="self-start"
                disabled={
                  !days ||
                  Number.isNaN(Number(days)) ||
                  Number(days) === 0 ||
                  note.trim().length < 3
                }
                loading={adjust.isPending}
              >
                Save adjustment
              </Button>
            </form>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const Balances = ({ policies }: { policies: LeavePolicy[] }) => {
  const { data: session } = useSession();
  const tracked = policies.filter((p) => p.accrual !== 'none' && p.active);
  const [type, setType] = useState(tracked[0]?.code ?? '');
  const thisYear = Number(lagosNow().dateKey.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const overview = useBalanceOverview(type, year);
  const [open, setOpen] = useState<OverviewRow | null>(null);
  const policy = tracked.find((p) => p.code === type);

  return (
    <>
      <FilterBar>
        <Field label="Type">
          {(p) => (
            <Select
              {...p}
              value={type}
              className="w-52"
              onChange={(e) => setType(e.target.value)}
            >
              {tracked.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Year">
          {(p) => (
            <Select
              {...p}
              value={year}
              className="w-28"
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </FilterBar>
      <Surface>
        {overview.isPending ? (
          <Skeleton className="m-5 h-24" />
        ) : overview.isError ? (
          <ErrorNote error={overview.error} onRetry={() => overview.refetch()} />
        ) : (
          <DataTable
            caption={`${overview.data.name} balances`}
            rows={overview.data.rows}
            rowKey={(r) => r.staff._id}
            onRowClick={(r) => setOpen(r)}
            empty={<EmptyState title="No one has this type" />}
            columns={[
              {
                key: 'name',
                header: 'Name',
                cell: (r) => <span className="font-[560]">{r.staff.name}</span>,
              },
              {
                key: 'dept',
                header: 'Department',
                cell: (r) => r.staff.department?.name ?? '—',
                secondary: true,
              },
              {
                key: 'credited',
                header: 'Earned',
                cell: (r) => formatDays(r.credited),
                numeric: true,
                secondary: true,
              },
              {
                key: 'carried',
                header: 'Carried over',
                cell: (r) => formatDays(r.carriedOver),
                numeric: true,
                secondary: true,
              },
              {
                key: 'used',
                header: 'Used',
                cell: (r) => formatDays(r.used),
                numeric: true,
              },
              {
                key: 'pending',
                header: 'Waiting',
                cell: (r) => formatDays(r.pending),
                numeric: true,
                secondary: true,
              },
              {
                key: 'available',
                header: 'Available',
                cell: (r) => (
                  <span className="font-[560]">{formatDays(r.available)}</span>
                ),
                numeric: true,
              },
            ]}
          />
        )}
      </Surface>
      {open && policy ? (
        <PersonLedger
          row={open}
          type={policy}
          year={year}
          canAdjust={can(session, 'leave:manage')}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
};

// ===================== leave types =====================

const EMPTY_POLICY: Omit<LeavePolicy, '_id' | 'code'> = {
  name: '',
  active: true,
  accrual: 'yearly',
  entitlementDays: 5,
  carryOverMax: 0,
  carryOverExpiryMonth: null,
  afterProbationOnly: false,
  gender: 'any',
  paid: true,
  countCalendarDays: false,
  attachmentRequiredOverDays: null,
  backdatable: false,
};

const PolicyDialog = ({
  policy,
  open,
  onOpenChange,
}: {
  policy: LeavePolicy | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const [v, setV] = useState(EMPTY_POLICY);
  useEffect(() => {
    if (open) setV(policy ? { ...EMPTY_POLICY, ...policy } : EMPTY_POLICY);
  }, [open, policy]);
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) =>
    setV((s) => ({ ...s, [k]: x }));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: v.name,
        accrual: v.accrual,
        entitlementDays: Number(v.entitlementDays),
        carryOverMax: Number(v.carryOverMax),
        carryOverExpiryMonth: v.carryOverExpiryMonth,
        afterProbationOnly: v.afterProbationOnly,
        gender: v.gender,
        paid: v.paid,
        countCalendarDays: v.countCalendarDays,
        attachmentRequiredOverDays: v.attachmentRequiredOverDays,
        backdatable: v.backdatable,
        active: v.active,
      };
      return policy
        ? api.put(`/leave/policies/${policy._id}`, body)
        : api.post('/leave/policies', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leave'] });
      toast.success(
        policy
          ? 'Leave type saved. Balances use the new rules from now on.'
          : 'Leave type added',
      );
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const check = (
    k: 'afterProbationOnly' | 'paid' | 'countCalendarDays' | 'backdatable' | 'active',
    label: string,
    hint: string,
  ) => (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-adire"
        checked={v[k]}
        onChange={(e) => set(k, e.target.checked)}
      />
      <span>
        <span className="font-[560]">{label}</span>
        <span className="block text-muted">{hint}</span>
      </span>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        title={policy ? `Edit ${policy.name.toLowerCase()}` : 'Add a leave type'}
        footer={
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={!v.name.trim()}
            onClick={() => save.mutate()}
          >
            {policy ? 'Save leave type' : 'Add leave type'}
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <Field
            label="Name"
            hint={policy ? 'Renaming doesn’t affect past requests.' : undefined}
          >
            {(f) => (
              <Input
                {...f}
                value={v.name}
                onChange={(e) => set('name', e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How it builds up">
              {(f) => (
                <Select
                  {...f}
                  value={v.accrual}
                  onChange={(e) =>
                    set('accrual', e.target.value as LeavePolicy['accrual'])
                  }
                >
                  <option value="yearly">All at the start of the year</option>
                  <option value="monthly">A twelfth each month</option>
                  <option value="none">Not tracked (no balance)</option>
                </Select>
              )}
            </Field>
            {v.accrual !== 'none' ? (
              <Field label="Days a year">
                {(f) => (
                  <Input
                    {...f}
                    type="number"
                    min={0}
                    max={366}
                    value={v.entitlementDays}
                    onChange={(e) => set('entitlementDays', Number(e.target.value))}
                  />
                )}
              </Field>
            ) : null}
            {v.accrual !== 'none' ? (
              <Field label="Can carry into next year (days)">
                {(f) => (
                  <Input
                    {...f}
                    type="number"
                    min={0}
                    max={366}
                    value={v.carryOverMax}
                    onChange={(e) => set('carryOverMax', Number(e.target.value))}
                  />
                )}
              </Field>
            ) : null}
            {v.accrual !== 'none' && v.carryOverMax > 0 ? (
              <Field label="Carried days must be used by">
                {(f) => (
                  <Select
                    {...f}
                    value={v.carryOverExpiryMonth ?? ''}
                    onChange={(e) =>
                      set(
                        'carryOverExpiryMonth',
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                  >
                    <option value="">No limit</option>
                    {MONTHS.slice(1).map((m, i) => (
                      <option key={m} value={i + 2}>
                        1 {m}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            <Field label="Who can take it">
              {(f) => (
                <Select
                  {...f}
                  value={v.gender}
                  onChange={(e) => set('gender', e.target.value as LeavePolicy['gender'])}
                >
                  <option value="any">Everyone</option>
                  <option value="female">Women</option>
                  <option value="male">Men</option>
                </Select>
              )}
            </Field>
            <Field
              label="Needs a document when longer than (days)"
              hint="Leave empty if never. 0 means always."
            >
              {(f) => (
                <Input
                  {...f}
                  type="number"
                  min={0}
                  value={v.attachmentRequiredOverDays ?? ''}
                  onChange={(e) =>
                    set(
                      'attachmentRequiredOverDays',
                      e.target.value === '' ? null : Number(e.target.value),
                    )
                  }
                />
              )}
            </Field>
          </div>
          <div className="flex flex-col gap-3">
            {check(
              'afterProbationOnly',
              'Only after probation',
              'People on probation can’t request it yet.',
            )}
            {check(
              'backdatable',
              'Can be requested afterwards',
              'For example sick days, up to the backdating limit in Settings.',
            )}
            {check(
              'countCalendarDays',
              'Count calendar days',
              'Every day counts, including weekends (for example maternity leave).',
            )}
            {check('paid', 'Paid', 'Unpaid leave is deducted in payroll.')}
            {policy
              ? check(
                  'active',
                  'Available',
                  'Turn off to stop new requests. Past requests stay.',
                )
              : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const describe = (p: LeavePolicy) =>
  [
    p.accrual === 'none'
      ? 'Not tracked'
      : `${formatDays(p.entitlementDays)} days a year${p.accrual === 'monthly' ? ', earned monthly' : ''}`,
    p.carryOverMax
      ? `up to ${formatDays(p.carryOverMax)} carried over${p.carryOverExpiryMonth ? ` until 1 ${MONTHS[p.carryOverExpiryMonth - 1]}` : ''}`
      : null,
    p.afterProbationOnly ? 'after probation' : null,
    p.gender !== 'any' ? (p.gender === 'female' ? 'women' : 'men') : null,
    p.countCalendarDays ? 'calendar days' : null,
    p.attachmentRequiredOverDays != null
      ? p.attachmentRequiredOverDays === 0
        ? 'document needed'
        : `document over ${p.attachmentRequiredOverDays} days`
      : null,
    p.paid ? null : 'unpaid',
  ]
    .filter(Boolean)
    .join(', ');

const LeaveTypes = ({ policies }: { policies: LeavePolicy[] }) => {
  const { data: session } = useSession();
  const [editing, setEditing] = useState<LeavePolicy | null>(null);
  const [open, setOpen] = useState(false);
  const manage = can(session, 'leave:manage');
  return (
    <Surface aria-labelledby="types">
      <SurfaceHeader
        id="types"
        title="Leave types"
        action={
          manage ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => (setEditing(null), setOpen(true))}
            >
              Add leave type
            </Button>
          ) : null
        }
      >
        Defaults follow the Nigerian Labour Act: at least 6 working days’ annual leave
        after 12 months, up to 12 paid sick days, and 12 weeks’ maternity leave.
      </SurfaceHeader>
      <ul className="divide-y divide-line">
        {policies.map((p) => (
          <li
            key={p._id}
            className="flex flex-wrap items-start justify-between gap-3 px-5 py-3"
          >
            <span className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 font-[560]">
                {p.name}
                {!p.active ? <Badge>Off</Badge> : null}
              </span>
              <span className="text-sm text-muted">{describe(p)}</span>
            </span>
            {manage ? (
              <Button size="sm" onClick={() => (setEditing(p), setOpen(true))}>
                Edit
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <PolicyDialog policy={editing} open={open} onOpenChange={setOpen} />
    </Surface>
  );
};

// ===================== page =====================

export const LeaveRequestsPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('focus') ? 'all' : (params.get('tab') ?? 'waiting');
  const policies = useAllLeavePolicies();
  const queue = useLeaveQueue();
  const depts = useDepartments();
  const [month, setMonth] = useState(lagosNow().monthKey);
  const [dept, setDept] = useState('');
  const typeName = (code: string) =>
    policies.data?.find((p) => p.code === code)?.name ?? code;

  return (
    <>
      <PageHeader
        title="Leave"
        description="Requests, who’s off, balances and leave types."
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = new URLSearchParams(params);
          next.delete('focus');
          if (v === 'waiting') next.delete('tab');
          else next.set('tab', v);
          setParams(next, { replace: true });
        }}
      >
        <TabsList>
          <Tab value="waiting">
            Waiting{' '}
            {queue.data?.length ? <Badge tone="late">{queue.data.length}</Badge> : null}
          </Tab>
          <Tab value="all">All requests</Tab>
          <Tab value="calendar">Calendar</Tab>
          <Tab value="balances">Balances</Tab>
          <Tab value="types">Leave types</Tab>
        </TabsList>
        <TabsContent value="waiting">
          <LeaveApprovals />
        </TabsContent>
        <TabsContent value="all">
          <AllRequests typeName={typeName} />
        </TabsContent>
        <TabsContent value="calendar">
          <FilterBar>
            <Field label="Department">
              {(p) => (
                <Select
                  {...p}
                  value={dept}
                  className="w-48"
                  onChange={(e) => setDept(e.target.value)}
                >
                  <option value="">Everyone</option>
                  {depts.data?.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="ml-auto self-end">
              <MonthPicker value={month} onChange={setMonth} />
            </div>
          </FilterBar>
          <Surface>
            <LeaveCalendar month={month} department={dept} />
          </Surface>
        </TabsContent>
        <TabsContent value="balances">
          {policies.data ? (
            <Balances policies={policies.data} />
          ) : (
            <Skeleton className="h-40" />
          )}
        </TabsContent>
        <TabsContent value="types">
          {policies.isError ? (
            <ErrorNote error={policies.error} onRetry={() => policies.refetch()} />
          ) : policies.data ? (
            <LeaveTypes policies={policies.data} />
          ) : (
            <Skeleton className="h-40" />
          )}
        </TabsContent>
      </Tabs>
    </>
  );
};
