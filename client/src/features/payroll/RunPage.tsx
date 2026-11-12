import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, Download, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import {
  DataTable,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import { formatMonthKey, formatNaira, formatWhen, plural } from '@/lib/format';
import type { Payroll, PayrollRun } from '@/lib/types';
import { useStaffOptions } from '@/features/admin/hooks';
import {
  downloadFile,
  PAY_ITEM_LABEL,
  payrollKeys,
  RUN_STATUS_LABEL,
  RUN_STATUS_TONE,
  usePayItems,
  useRun,
  useRunReport,
} from './hooks';
import { PayslipDialog } from './PayslipView';

const Totals = ({ run }: { run: PayrollRun }) => (
  <dl className="mb-6 grid gap-x-8 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
    {(
      [
        ['People', String(run.totals.headcount)],
        ['Gross pay', formatNaira(run.totals.gross)],
        ['PAYE', formatNaira(run.totals.paye)],
        ['Pension and NHF', formatNaira(run.totals.pension + run.totals.nhf)],
        ['Net pay', formatNaira(run.totals.net)],
        ['Cost to the company', formatNaira(run.totals.employerCost)],
      ] as const
    ).map(([label, value]) => (
      <div key={label}>
        <dt className="text-sm text-muted">{label}</dt>
        <dd className="text-xl font-[500] tabular">{value}</dd>
      </div>
    ))}
  </dl>
);

const ItemDialog = ({
  month,
  open,
  onOpenChange,
}: {
  month: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const people = useStaffOptions(open);
  const [v, setV] = useState({
    staffId: '',
    kind: 'bonus',
    label: '',
    amount: '',
    taxable: true,
  });
  const save = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>('/payroll/items', {
        ...v,
        month,
        amount: Number(v.amount),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['payroll'] });
      toast.success(r.message);
      setV({ staffId: '', kind: 'bonus', label: '', amount: '', taxable: true });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Add to ${formatMonthKey(month)}`}
        description="A one-off amount for one person. To correct a paid month, add it here with a clear label."
        footer={
          <Button
            variant="primary"
            disabled={!v.staffId || !v.label.trim() || !(Number(v.amount) > 0)}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Add
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Person">
            {(p) => (
              <Select
                {...p}
                value={v.staffId}
                onChange={(e) => setV({ ...v, staffId: e.target.value })}
              >
                <option value="">Choose someone</option>
                {people.data?.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type">
              {(p) => (
                <Select
                  {...p}
                  value={v.kind}
                  onChange={(e) => setV({ ...v, kind: e.target.value })}
                >
                  {Object.entries(PAY_ITEM_LABEL).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Amount (₦)">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  value={v.amount}
                  onChange={(e) => setV({ ...v, amount: e.target.value })}
                />
              )}
            </Field>
          </div>
          <Field label="Shown on the payslip as">
            {(p) => (
              <Input
                {...p}
                value={v.label}
                placeholder="e.g. Q3 sales bonus"
                onChange={(e) => setV({ ...v, label: e.target.value })}
              />
            )}
          </Field>
          {v.kind === 'bonus' || v.kind === 'allowance' ? (
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-adire"
                checked={v.taxable}
                onChange={(e) => setV({ ...v, taxable: e.target.checked })}
              />
              Taxed through PAYE
            </label>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const Items = ({ run, manage }: { run: PayrollRun; manage: boolean }) => {
  const qc = useQueryClient();
  const items = usePayItems(run.month);
  const [open, setOpen] = useState(false);
  const editable = ['draft', 'review'].includes(run.status);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/payroll/items/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payroll'] });
      toast.success('Removed and recalculated');
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Surface aria-labelledby="items">
      <SurfaceHeader
        id="items"
        title="One-off items"
        action={
          manage && editable ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus />
              Add item
            </Button>
          ) : null
        }
      >
        Bonuses, reimbursements, extra allowances and other deductions for this month.
      </SurfaceHeader>
      {items.isPending ? (
        <Skeleton className="m-5 h-16" />
      ) : items.isError ? (
        <ErrorNote error={items.error} />
      ) : items.data.length === 0 ? (
        <EmptyState title="None this month" />
      ) : (
        <ul className="divide-y divide-line">
          {items.data.map((i) => (
            <li
              key={i._id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            >
              <span>
                <span className="block font-[560]">
                  {typeof i.staff === 'object' ? i.staff.name : ''}
                </span>
                <span className="text-sm text-muted">
                  {PAY_ITEM_LABEL[i.kind]}: {i.label}
                  {i.kind !== 'deduction' && !i.taxable ? ', not taxed' : ''}
                </span>
              </span>
              <span className="flex items-center gap-3">
                <span
                  className={`tabular ${i.kind === 'deduction' ? 'text-absent' : ''}`}
                >
                  {i.kind === 'deduction' ? '−' : ''}
                  {formatNaira(i.amount)}
                </span>
                {manage && editable ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={remove.isPending && remove.variables === i._id}
                    onClick={() => remove.mutate(i._id)}
                  >
                    Remove
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ItemDialog month={run.month} open={open} onOpenChange={setOpen} />
    </Surface>
  );
};

const Reports = ({ run }: { run: PayrollRun }) => {
  const { data: session } = useSession();
  const report = useRunReport(run._id);
  const [busy, setBusy] = useState(false);
  if (report.isPending) return <Skeleton className="h-40" />;
  if (report.isError)
    return <ErrorNote error={report.error} onRetry={() => report.refetch()} />;
  const s = report.data.statutory;
  return (
    <div className="flex flex-col gap-6">
      <Surface aria-labelledby="by-dept">
        <SurfaceHeader id="by-dept" title="By department" />
        <DataTable
          caption="Payroll by department"
          rows={report.data.byDepartment}
          rowKey={(r) => r.department}
          columns={[
            {
              key: 'd',
              header: 'Department',
              cell: (r) => <span className="font-[560]">{r.department}</span>,
            },
            {
              key: 'n',
              header: 'People',
              cell: (r) => r.headcount,
              numeric: true,
              secondary: true,
            },
            {
              key: 'g',
              header: 'Gross',
              cell: (r) => formatNaira(r.gross),
              numeric: true,
            },
            {
              key: 'p',
              header: 'PAYE',
              cell: (r) => formatNaira(r.paye),
              numeric: true,
              secondary: true,
            },
            { key: 'net', header: 'Net', cell: (r) => formatNaira(r.net), numeric: true },
            {
              key: 'c',
              header: 'Total cost',
              cell: (r) => formatNaira(r.employerCost),
              numeric: true,
              secondary: true,
            },
          ]}
        />
      </Surface>
      <Surface aria-labelledby="statutory">
        <SurfaceHeader
          id="statutory"
          title="Statutory remittances"
          action={
            s && can(session, 'payroll:manage') && can(session, 'staff:sensitive') ? (
              <Button
                size="sm"
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await downloadFile(
                      `/payroll/runs/${run._id}/statutory.xlsx`,
                      `statutory-${run.month}.xlsx`,
                    );
                  } catch (e) {
                    toast.error((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Download />
                Download schedules
              </Button>
            ) : null
          }
        >
          {s
            ? 'With TINs, RSA PINs and NHF numbers in the download.'
            : 'Available once the payroll is approved.'}
        </SurfaceHeader>
        {s ? (
          <dl className="grid gap-x-8 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-sm text-muted">PAYE to the state tax office</dt>
              <dd className="text-xl font-[500] tabular">{formatNaira(s.paye.total)}</dd>
              <dd className="text-sm text-muted">
                {plural(s.paye.rows.length, 'person', 'people')}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Pension to PFAs</dt>
              <dd className="text-xl font-[500] tabular">
                {formatNaira(s.pension.employee + s.pension.employer)}
              </dd>
              <dd className="text-sm text-muted">
                {plural(s.pension.byPfa.length, 'PFA')}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted">National Housing Fund</dt>
              <dd className="text-xl font-[500] tabular">{formatNaira(s.nhf.total)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">NSITF</dt>
              <dd className="text-xl font-[500] tabular">{formatNaira(s.nsitf.total)}</dd>
            </div>
          </dl>
        ) : null}
      </Surface>
    </div>
  );
};

export const RunPage = () => {
  const { id = '' } = useParams();
  const { data: session } = useSession();
  const qc = useQueryClient();
  const data = useRun(id);
  const [open, setOpen] = useState<Payroll | null>(null);
  const [paying, setPaying] = useState(false);
  const [method, setMethod] = useState('Bank Transfer');
  const [backNote, setBackNote] = useState('');
  const [sendingBack, setSendingBack] = useState(false);
  const [busy, setBusy] = useState('');
  const manage = can(session, 'payroll:manage');

  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: object }) =>
      api.post<{ message: string }>(`/payroll/runs/${id}/${action}`, body ?? {}),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: payrollKeys.run(id) });
      qc.invalidateQueries({ queryKey: payrollKeys.runs });
      toast.success(r.message, { duration: 8000 });
      setPaying(false);
      setSendingBack(false);
    },
    onError: (e) => toast.error(e.message, { duration: 10_000 }),
  });
  const download = async (format: 'xlsx' | 'csv') => {
    setBusy(format);
    try {
      await downloadFile(
        `/payroll/runs/${id}/bank-schedule`,
        `bank-schedule-${data.data?.run.month}.${format}`,
        { format },
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const back = (
    <Link
      to="/admin/payroll"
      className="mb-1 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
    >
      <ChevronLeft className="size-4" aria-hidden />
      Payroll
    </Link>
  );
  if (data.isPending) return <Skeleton className="h-60 w-full" />;
  if (data.isError)
    return (
      <>
        <PageHeader title="Payroll" back={back} />
        <ErrorNote error={data.error} onRetry={() => data.refetch()} />
      </>
    );
  const { run, payslips, rules } = data.data;
  const pending = act.isPending ? act.variables?.action : '';

  const actions = manage ? (
    run.status === 'draft' ? (
      <>
        <Button
          loading={pending === 'recalculate'}
          onClick={() => act.mutate({ action: 'recalculate' })}
        >
          Recalculate
        </Button>
        <Button
          variant="primary"
          loading={pending === 'submit'}
          onClick={() => act.mutate({ action: 'submit' })}
        >
          Send for review
        </Button>
      </>
    ) : run.status === 'review' ? (
      <>
        <Button onClick={() => setSendingBack(true)}>Send back</Button>
        <Button
          variant="primary"
          loading={pending === 'approve'}
          onClick={() => act.mutate({ action: 'approve' })}
        >
          Approve payroll
        </Button>
      </>
    ) : (
      <>
        {can(session, 'staff:sensitive') ? (
          <Button loading={busy === 'xlsx'} onClick={() => download('xlsx')}>
            <Download />
            Bank schedule
          </Button>
        ) : null}
        {run.status === 'approved' ? (
          <Button variant="primary" onClick={() => setPaying(true)}>
            Mark paid
          </Button>
        ) : null}
      </>
    )
  ) : null;

  return (
    <>
      <PageHeader
        back={back}
        title={`Payroll for ${formatMonthKey(run.month)}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={RUN_STATUS_TONE[run.status]}>
              {RUN_STATUS_LABEL[run.status]}
            </Badge>
            {[
              run.createdBy?.name && `Started by ${run.createdBy.name}`,
              run.submittedBy?.name && `sent for review by ${run.submittedBy.name}`,
              run.approvedBy?.name &&
                `approved by ${run.approvedBy.name} ${formatWhen(run.approvedAt)}`,
              run.lockedAt && `paid ${formatWhen(run.lockedAt)}`,
            ]
              .filter(Boolean)
              .join(', ')}
          </span>
        }
        actions={actions}
      />

      {run.sentBackNote && run.status === 'draft' ? (
        <p
          role="status"
          className="mb-4 rounded-control border border-late/40 bg-late-soft px-4 py-3 text-sm"
        >
          Sent back: “{run.sentBackNote}”
        </p>
      ) : null}
      {rules.newerVersion && ['draft', 'review'].includes(run.status) ? (
        <p
          role="status"
          className="mb-4 rounded-control border border-line bg-surface-2 px-4 py-3 text-sm"
        >
          The tax and statutory rules changed (version {rules.newerVersion}). Recalculate
          to use them.
        </p>
      ) : null}
      {run.warnings.length ? (
        <details className="mb-6 rounded-control border border-late/40 bg-late-soft px-4 py-3 text-sm">
          <summary className="flex cursor-pointer items-center gap-2 font-[560]">
            <AlertTriangle className="size-4 text-late" aria-hidden />
            {plural(run.warnings.length, 'thing', 'things')} to check
          </summary>
          <ul className="mt-2 list-disc pl-6">
            {run.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      ) : null}

      <Totals run={run} />

      <Tabs defaultValue="payslips">
        <TabsList>
          <Tab value="payslips">Payslips</Tab>
          <Tab value="items">One-off items</Tab>
          <Tab value="reports">Reports</Tab>
        </TabsList>
        <TabsContent value="payslips">
          <Surface>
            <DataTable
              caption="Payslips"
              rows={payslips}
              rowKey={(p) => p._id}
              onRowClick={(p) => setOpen(p)}
              empty={<EmptyState title="No one to pay this month" />}
              columns={[
                {
                  key: 'name',
                  header: 'Name',
                  cell: (p) => (
                    <span>
                      <span className="block font-[560]">{p.snapshot?.name}</span>
                      <span className="text-sm text-muted">
                        {p.snapshot?.department ?? 'No department'}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'gross',
                  header: 'Gross',
                  cell: (p) => formatNaira(p.baseSalary),
                  numeric: true,
                },
                {
                  key: 'paye',
                  header: 'PAYE',
                  cell: (p) => formatNaira(p.paye ?? 0),
                  numeric: true,
                  secondary: true,
                },
                {
                  key: 'pension',
                  header: 'Pension',
                  cell: (p) => formatNaira(p.pension ?? 0),
                  numeric: true,
                  secondary: true,
                },
                {
                  key: 'other',
                  header: 'NHF and other',
                  cell: (p) =>
                    formatNaira(p.totalDeductions - (p.paye ?? 0) - (p.pension ?? 0)),
                  numeric: true,
                  secondary: true,
                },
                {
                  key: 'net',
                  header: 'Net',
                  cell: (p) => (
                    <span className="flex items-center justify-end gap-2 font-[560]">
                      {p.warnings?.length ? (
                        <AlertTriangle
                          className="size-4 text-late"
                          aria-label="Check this payslip"
                        />
                      ) : null}
                      {formatNaira(p.netSalary)}
                    </span>
                  ),
                  numeric: true,
                },
              ]}
            />
          </Surface>
        </TabsContent>
        <TabsContent value="items">
          <Items run={run} manage={manage} />
        </TabsContent>
        <TabsContent value="reports">
          <Reports run={run} />
        </TabsContent>
      </Tabs>

      {open ? <PayslipDialog payroll={open} onClose={() => setOpen(null)} /> : null}
      <Dialog open={paying} onOpenChange={setPaying}>
        <DialogContent
          title="Mark this payroll paid?"
          description="Do this once the transfers have gone out. Payslips are marked paid and emailed to everyone, loan repayments are recorded, and the month is closed."
          footer={
            <Button
              variant="primary"
              loading={pending === 'lock'}
              onClick={() =>
                act.mutate({ action: 'lock', body: { paymentMethod: method } })
              }
            >
              Mark paid and close
            </Button>
          }
        >
          <Field label="Paid by">
            {(p) => (
              <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option>Bank Transfer</option>
                <option>Cash</option>
                <option>Check</option>
              </Select>
            )}
          </Field>
        </DialogContent>
      </Dialog>
      <Dialog open={sendingBack} onOpenChange={setSendingBack}>
        <DialogContent
          title="Send back to draft?"
          description="Whoever prepared it sees your note and can fix it."
          footer={
            <Button
              loading={pending === 'send-back'}
              onClick={() =>
                act.mutate({ action: 'send-back', body: { note: backNote || undefined } })
              }
            >
              Send back
            </Button>
          }
        >
          <Field label="What needs fixing">
            {(p) => (
              <Input
                {...p}
                value={backNote}
                onChange={(e) => setBackNote(e.target.value)}
              />
            )}
          </Field>
        </DialogContent>
      </Dialog>
    </>
  );
};
