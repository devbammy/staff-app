import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Download, Plus, Printer, Search, Upload } from 'lucide-react';
import { PrintCardsDialog } from '@/features/people/IdCard';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { Avatar, EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DataTable,
  FilterBar,
  PageHeader,
  Pagination,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import { formatDate, formatNaira, formatWorkDate, lagosNow, plural } from '@/lib/format';
import type { ChangeRequest, ImportResult, PageMeta, Staff } from '@/lib/types';
import { PersonForm } from '@/features/people/PersonForm';
import { StageBadge } from '@/features/people/PersonPage';
import {
  FIELD_LABEL,
  newPassword,
  useChangeRequests,
  usePeopleAlerts,
} from '@/features/people/hooks';
import {
  ADMIN_ROLE_LABEL,
  deptName,
  downloadBlob,
  ROLE_LABEL,
  useDepartments,
} from './hooks';

// ---------- import ----------

const TEMPLATE =
  'Name,Email,Role,Department,Job title,Grade,Employment type,Start date,Probation end date,Manager email,Work location,Phone,Gender,Salary\r\n' +
  'Ada Okafor,ada@example.com,Staff,Engineering,Developer,L2,Full time,2026-01-05,2026-07-05,lead@example.com,Lokoja office,08030000000,female,250000\r\n';

const ImportDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  useEffect(() => {
    if (open) {
      setFile(null);
      setResult(null);
      setPassword(newPassword());
    }
  }, [open]);

  const run = useMutation({
    mutationFn: (dryRun: boolean) => {
      const body = new FormData();
      body.append('file', file!);
      body.append('dryRun', String(dryRun));
      body.append('temporaryPassword', password);
      return api.post<ImportResult>('/people/import', body);
    },
    onSuccess: (r) => {
      setResult(r);
      if (r.applied) {
        qc.invalidateQueries({ queryKey: ['admin'] });
        qc.invalidateQueries({ queryKey: ['directory'] });
        toast.success(
          `${plural(r.created, 'person', 'people')} added. Share the temporary password privately.`,
          {
            duration: 8000,
          },
        );
        onOpenChange(false);
      }
    },
    onError: (e) => toast.error(e.message),
  });

  const problems = result?.rows.filter((r) => r.errors.length) ?? [];
  const checked = result && !result.applied;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        title="Import people"
        description="Upload a CSV or Excel file with one person per row. We check every row first, and nothing is added unless every row is right."
        footer={
          <>
            <Button
              disabled={!file}
              loading={run.isPending && run.variables === true}
              onClick={() => run.mutate(true)}
            >
              Check file
            </Button>
            <Button
              variant="primary"
              disabled={!file || !checked || problems.length > 0 || password.length < 8}
              loading={run.isPending && run.variables === false}
              onClick={() => run.mutate(false)}
            >
              {checked && !problems.length
                ? `Add ${plural(result.valid, 'person', 'people')}`
                : 'Add people'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Columns: Name and Email are required. Role, Department, Job title, Grade,
            Employment type, Start date, Probation end date, Manager email, Work location,
            Phone, Gender and Salary are optional. Dates can be YYYY-MM-DD or DD/MM/YYYY.{' '}
            <button
              type="button"
              className="font-[560] text-adire hover:underline"
              onClick={() =>
                downloadBlob(
                  new Blob([TEMPLATE], { type: 'text/csv' }),
                  'people-template.csv',
                )
              }
            >
              Download a template
            </button>
          </p>
          <Field label="File" hint="Up to 500 people and 1 MB.">
            {(p) => (
              <Input
                {...p}
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setResult(null);
                }}
              />
            )}
          </Field>
          <Field
            label="Temporary password for everyone"
            hint="Each person must change it at first sign-in."
          >
            {(p) => (
              <Input
                {...p}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
                className="font-[560]"
              />
            )}
          </Field>
          {checked ? (
            problems.length ? (
              <div role="alert" className="flex flex-col gap-2">
                <p className="font-[560] text-absent">
                  {plural(problems.length, 'row needs', 'rows need')} fixing. Nothing was
                  added.
                </p>
                <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-control border border-line text-sm">
                  {problems.map((r) => (
                    <li key={r.row} className="px-3 py-2">
                      <span className="font-[560]">Row {r.row}</span>
                      {r.email ? (
                        <span className="text-muted"> ({r.email})</span>
                      ) : null}: {r.errors.join('; ')}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-ontime" role="status">
                All {plural(result.valid, 'row')} look right.
              </p>
            )
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ---------- change requests ----------

const describeChange = (key: string, value: unknown): string => {
  if (value == null) return 'remove';
  if (typeof value !== 'object')
    return key === 'dateOfBirth' ? formatWorkDate(String(value)) : String(value);
  if (Array.isArray(value))
    return (
      value
        .map((c: { name?: string; phone?: string }) =>
          [c.name, c.phone].filter(Boolean).join(', '),
        )
        .join('; ') || 'none'
    );
  return Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${SUB_LABEL[k] ?? k} ${v ?? '(remove)'}`)
    .join('; ');
};

const SUB_LABEL: Record<string, string> = {
  bankName: 'Bank',
  accountName: 'Account name',
  accountNumber: 'Account number',
  pfa: 'PFA',
  rsaPin: 'RSA PIN',
  line: 'Street',
  city: 'City',
  state: 'State',
  name: 'Name',
  relationship: 'Relationship',
  phone: 'Phone',
  address: 'Address',
};

const ChangeRequestRow = ({ request }: { request: ChangeRequest }) => {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') =>
      api.post(`/people/change-requests/${request._id}/${decision}`, {
        note: note || undefined,
      }),
    onSuccess: (_d, decision) => {
      qc.invalidateQueries({ queryKey: ['admin', 'people'] });
      toast.success(
        decision === 'approve' ? 'Change approved and saved' : 'Change rejected',
      );
    },
    onError: (e) => toast.error(e.message),
  });
  const staff = typeof request.staff === 'object' ? request.staff : null;
  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          {staff ? (
            <Link
              to={`/admin/staff/${staff._id}?tab=personal`}
              className="font-[560] hover:underline"
            >
              {staff.name}
            </Link>
          ) : (
            'Someone'
          )}{' '}
          <span className="text-muted">asked {formatDate(request.createdAt)}</span>
        </p>
        {request.status !== 'pending' ? <StatusBadge status={request.status} /> : null}
      </div>
      <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-1.5 text-sm">
        {Object.entries(request.changes)
          .filter(([k]) => k !== 'note')
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{FIELD_LABEL[k] ?? k}</dt>
              <dd className="min-w-0 wrap-break-word">{describeChange(k, v)}</dd>
            </div>
          ))}
      </dl>
      {request.note ? <p className="text-sm">“{request.note}”</p> : null}
      {request.status === 'pending' ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label="Reply (optional)" className="flex-1">
            {(p) => (
              <Input
                {...p}
                placeholder="Shown to them with your decision"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <div className="flex gap-2">
            <Button
              variant="danger"
              loading={decide.isPending && decide.variables === 'reject'}
              onClick={() => decide.mutate('reject')}
            >
              Reject
            </Button>
            <Button
              variant="primary"
              loading={decide.isPending && decide.variables === 'approve'}
              onClick={() => decide.mutate('approve')}
            >
              Approve change
            </Button>
          </div>
        </div>
      ) : request.reviewNote ? (
        <p className="text-sm text-muted">
          {request.reviewedBy?.name ?? 'HR'}: “{request.reviewNote}”
        </p>
      ) : null}
    </li>
  );
};

const ChangeRequests = () => {
  const [status, setStatus] = useState('pending');
  const list = useChangeRequests(status);
  return (
    <>
      <FilterBar>
        <Field label="Show">
          {(p) => (
            <Select
              {...p}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-44"
            >
              <option value="pending">Waiting for HR</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All</option>
            </Select>
          )}
        </Field>
      </FilterBar>
      <Surface>
        {list.isPending ? (
          <Skeleton className="m-5 h-24" />
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState
            title={status === 'pending' ? 'No changes waiting' : 'Nothing here'}
          >
            When someone updates their personal or bank details from their profile, it
            appears here for approval.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((r) => (
              <ChangeRequestRow key={r._id} request={r} />
            ))}
          </ul>
        )}
      </Surface>
    </>
  );
};

// ---------- alerts ----------

const Alerts = () => {
  const alerts = usePeopleAlerts();
  const a = alerts.data;
  if (!a) return null;
  const items: Array<{ key: string; text: ReactNode }> = [];
  const today = lagosNow().dateKey;
  for (const p of a.probation) {
    const overdue = p.probationEndDate.slice(0, 10) < today;
    items.push({
      key: `p-${p._id}`,
      text: (
        <>
          <Link to={`/admin/staff/${p._id}`} className="font-[560] hover:underline">
            {p.name}
          </Link>
          ’s probation {overdue ? 'ended' : 'ends'} {formatWorkDate(p.probationEndDate)}.
          Confirm or extend it.
        </>
      ),
    });
  }
  for (const d of a.documents ?? []) {
    items.push({
      key: `d-${d._id}`,
      text: (
        <>
          {d.staff ? (
            <Link
              to={`/admin/staff/${d.staff._id}?tab=documents`}
              className="font-[560] hover:underline"
            >
              {d.staff.name}
            </Link>
          ) : null}
          ’s {d.title} expires {formatWorkDate(d.expiresAt)}.
        </>
      ),
    });
  }
  if (!items.length) return null;
  return (
    <Surface className="mb-6" aria-labelledby="coming-up">
      <h2 id="coming-up" className="border-b border-line px-5 py-3 font-bold">
        Coming up in the next {a.days} days
      </h2>
      <ul className="divide-y divide-line text-sm">
        {items.slice(0, 6).map((i) => (
          <li key={i.key} className="px-5 py-2.5">
            {i.text}
          </li>
        ))}
      </ul>
      {items.length > 6 ? (
        <p className="px-5 pb-3 text-sm text-muted">And {items.length - 6} more.</p>
      ) : null}
    </Surface>
  );
};

// ---------- page ----------

export const PeoplePage = () => {
  const { data: session } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const depts = useDepartments();
  const manage = can(session, 'staff:manage');
  const tab = params.get('tab') === 'requests' && manage ? 'requests' : 'people';
  const alerts = usePeopleAlerts();
  const pending = alerts.data?.changeRequests ?? 0;

  // Debounce the search box
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = useQuery({
    queryKey: ['admin', 'staff', 'list', { search, department, role, status, page }],
    queryFn: () =>
      api.get<{ staff: Staff[]; meta: PageMeta }>('/admin/get-all-staff', {
        q: search,
        department,
        role,
        status: status || undefined,
        page,
        limit: 25,
        sort: 'name',
      }),
    placeholderData: keepPreviousData,
  });

  // Old links: /admin/staff?focus=<id>
  const focus = params.get('focus');
  if (focus) return <Navigate to={`/admin/staff/${focus}`} replace />;

  const exportFile = async (format: 'csv' | 'xlsx') => {
    setExporting(true);
    try {
      const blob = await api.blob('/people/export', { format });
      downloadBlob(blob, `people-${lagosNow().dateKey}.${format}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="People"
        description={
          list.data
            ? status === 'terminated'
              ? `${plural(list.data.meta.total, 'person has', 'people have')} left.`
              : status === 'all'
                ? `${plural(list.data.meta.total, 'person', 'people')}, including those who left.`
                : `${plural(list.data.meta.total, 'active person', 'active people')}.`
            : undefined
        }
        actions={
          <>
            <Button loading={exporting} onClick={() => exportFile('xlsx')}>
              <Download />
              Export
            </Button>
            {manage ? (
              <>
                <Button onClick={() => setPrinting(true)}>
                  <Printer />
                  Print ID cards
                </Button>
                <Button onClick={() => setImporting(true)}>
                  <Upload />
                  Import
                </Button>
                <Button variant="primary" onClick={() => setAdding(true)}>
                  <Plus />
                  Add person
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = new URLSearchParams(params);
          if (v === 'requests') next.set('tab', 'requests');
          else next.delete('tab');
          setParams(next, { replace: true });
        }}
      >
        {manage ? (
          <TabsList>
            <Tab value="people">Everyone</Tab>
            <Tab value="requests">
              Change requests
              {pending ? <Badge tone="late">{pending}</Badge> : null}
            </Tab>
          </TabsList>
        ) : null}
        <TabsContent value="people">
          <Alerts />
          <FilterBar>
            <Field label="Search" className="min-w-64 flex-1">
              {(p) => (
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    aria-hidden
                  />
                  <Input
                    {...p}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Name or email"
                    className="pl-9"
                  />
                </div>
              )}
            </Field>
            <Field label="Department">
              {(p) => (
                <Select
                  {...p}
                  value={department}
                  onChange={(e) => (setDepartment(e.target.value), setPage(1))}
                  className="w-48"
                >
                  <option value="">All</option>
                  {depts.data?.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Role">
              {(p) => (
                <Select
                  {...p}
                  value={role}
                  onChange={(e) => (setRole(e.target.value), setPage(1))}
                  className="w-40"
                >
                  <option value="">All</option>
                  <option value="staff">Staff</option>
                  <option value="manager">Team lead</option>
                  <option value="siwes">SIWES</option>
                </Select>
              )}
            </Field>
            <Field label="Status">
              {(p) => (
                <Select
                  {...p}
                  value={status}
                  onChange={(e) => (setStatus(e.target.value), setPage(1))}
                  className="w-40"
                >
                  <option value="">Active</option>
                  <option value="terminated">Left</option>
                  <option value="all">Everyone</option>
                </Select>
              )}
            </Field>
          </FilterBar>

          <Surface>
            {list.isPending ? (
              <div className="flex flex-col gap-3 p-5">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : list.isError ? (
              <ErrorNote error={list.error} onRetry={() => list.refetch()} />
            ) : (
              <>
                <DataTable
                  caption="People"
                  rows={list.data.staff}
                  rowKey={(s) => s._id}
                  onRowClick={(s) => navigate(`/admin/staff/${s._id}`)}
                  empty={
                    <EmptyState
                      title={search ? `No one matches “${search}”` : 'No people here yet'}
                    />
                  }
                  columns={[
                    {
                      key: 'name',
                      header: 'Name',
                      cell: (s) => (
                        <span className="flex items-center gap-3">
                          <Avatar
                            name={s.name}
                            photo={{ id: s._id, version: s.photoVersion }}
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2 font-[560]">
                              {s.name}
                              <StageBadge person={s} />
                            </span>
                            <span className="block text-sm text-muted">
                              {s.jobTitle || s.email}
                            </span>
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: 'dept',
                      header: 'Department',
                      cell: (s) =>
                        deptName(s.department) ?? (
                          <span className="text-muted">None</span>
                        ),
                      secondary: true,
                    },
                    {
                      key: 'role',
                      header: 'Role',
                      cell: (s) => (
                        <span className="flex flex-wrap items-center gap-1.5">
                          {ROLE_LABEL[s.role] ?? s.role}
                          {s.adminRole ? (
                            <Badge tone="adire">{ADMIN_ROLE_LABEL[s.adminRole]}</Badge>
                          ) : null}
                        </span>
                      ),
                    },
                    {
                      key: 'salary',
                      header: 'Salary',
                      cell: (s) => formatNaira(s.salary),
                      numeric: true,
                      secondary: true,
                    },
                  ]}
                />
                <Pagination meta={list.data.meta} onPage={setPage} />
              </>
            )}
          </Surface>
        </TabsContent>
        {manage ? (
          <TabsContent value="requests">
            <ChangeRequests />
          </TabsContent>
        ) : null}
      </Tabs>

      <PersonForm
        person={null}
        open={adding}
        onOpenChange={(o) => {
          if (!o) {
            setAdding(false);
            if (params.get('new')) {
              const next = new URLSearchParams(params);
              next.delete('new');
              setParams(next, { replace: true });
            }
          }
        }}
      />
      <ImportDialog open={importing} onOpenChange={setImporting} />
      <PrintCardsDialog open={printing} onOpenChange={setPrinting} />
    </>
  );
};
