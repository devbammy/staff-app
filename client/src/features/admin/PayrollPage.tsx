import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Plus, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import {
  DataTable,
  FilterBar,
  MonthPicker,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import {
  formatDate,
  formatMonthKey,
  formatNaira,
  formatWorkDay,
  lagosNow,
  plural,
} from '@/lib/format';
import type { Loan, PayrollConfig, PayrollRules } from '@/lib/types';
import {
  payrollKeys,
  pct,
  RUN_STATUS_LABEL,
  RUN_STATUS_TONE,
  useLoans,
  usePayrollConfig,
  useRuns,
} from '@/features/payroll/hooks';
import { useStaffOptions } from './hooks';

const previousMonth = () => {
  const [y, m] = lagosNow().monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

// ===================== runs =====================

const Runs = () => {
  const { data: session } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const runs = useRuns();
  const [month, setMonth] = useState(previousMonth());
  const start = useMutation({
    mutationFn: () => api.post<{ run: { _id: string } }>('/payroll/runs', { month }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: payrollKeys.runs });
      navigate(`/admin/payroll/runs/${r.run._id}`);
    },
    onError: (e) => toast.error(e.message),
  });
  const exists = runs.data?.some((r) => r.month === month);

  return (
    <div className="flex flex-col gap-6">
      {can(session, 'payroll:manage') ? (
        <Surface aria-labelledby="start">
          <SurfaceHeader id="start" title="Run payroll">
            Works out everyone’s pay for the month: salary structure, PAYE, pension, NHF,
            penalties, unpaid leave, loans and one-off items. Nothing is final until it’s
            approved.
          </SurfaceHeader>
          <div className="flex flex-wrap items-end gap-3 p-5">
            <MonthPicker value={month} onChange={setMonth} max={lagosNow().monthKey} />
            <Button
              variant="primary"
              disabled={exists}
              loading={start.isPending}
              onClick={() => start.mutate()}
            >
              {exists
                ? `${formatMonthKey(month)} already started`
                : `Start payroll for ${formatMonthKey(month)}`}
            </Button>
          </div>
        </Surface>
      ) : null}
      <Surface>
        {runs.isPending ? (
          <Skeleton className="m-5 h-24" />
        ) : runs.isError ? (
          <ErrorNote error={runs.error} onRetry={() => runs.refetch()} />
        ) : (
          <DataTable
            caption="Payroll runs"
            rows={runs.data}
            rowKey={(r) => r._id}
            onRowClick={(r) => navigate(`/admin/payroll/runs/${r._id}`)}
            empty={<EmptyState title="No payroll runs yet">Start one above.</EmptyState>}
            columns={[
              {
                key: 'month',
                header: 'Month',
                cell: (r) => (
                  <span className="font-[560]">{formatMonthKey(r.month)}</span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                cell: (r) => (
                  <Badge tone={RUN_STATUS_TONE[r.status]}>
                    {RUN_STATUS_LABEL[r.status]}
                  </Badge>
                ),
              },
              {
                key: 'people',
                header: 'People',
                cell: (r) => r.totals.headcount,
                numeric: true,
                secondary: true,
              },
              {
                key: 'gross',
                header: 'Gross',
                cell: (r) => formatNaira(r.totals.gross),
                numeric: true,
                secondary: true,
              },
              {
                key: 'net',
                header: 'Net pay',
                cell: (r) => formatNaira(r.totals.net),
                numeric: true,
              },
              {
                key: 'cost',
                header: 'Total cost',
                cell: (r) => formatNaira(r.totals.employerCost),
                numeric: true,
                secondary: true,
              },
            ]}
          />
        )}
      </Surface>
    </div>
  );
};

// ===================== loans =====================

const LoanDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const people = useStaffOptions(open);
  const [v, setV] = useState({
    staffId: '',
    kind: 'advance',
    description: '',
    principal: '',
    monthlyInstalment: '',
    startMonth: lagosNow().monthKey,
  });
  useEffect(() => {
    if (open)
      setV({
        staffId: '',
        kind: 'advance',
        description: '',
        principal: '',
        monthlyInstalment: '',
        startMonth: lagosNow().monthKey,
      });
  }, [open]);
  const save = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>('/payroll/loans', {
        ...v,
        principal: Number(v.principal),
        monthlyInstalment: Number(v.monthlyInstalment),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['payroll', 'loans'] });
      toast.success(r.message);
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const months =
    Number(v.principal) && Number(v.monthlyInstalment)
      ? Math.ceil(Number(v.principal) / Number(v.monthlyInstalment))
      : 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add a loan or advance"
        description="Repaid from monthly pay, starting with the month you choose."
        footer={
          <Button
            variant="primary"
            disabled={!v.staffId || !months}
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
                  <option value="advance">Salary advance</option>
                  <option value="loan">Loan</option>
                </Select>
              )}
            </Field>
            <Field label="What it’s for (optional)">
              {(p) => (
                <Input
                  {...p}
                  value={v.description}
                  onChange={(e) => setV({ ...v, description: e.target.value })}
                />
              )}
            </Field>
            <Field label="Amount (₦)">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  value={v.principal}
                  onChange={(e) => setV({ ...v, principal: e.target.value })}
                />
              )}
            </Field>
            <Field
              label="Monthly repayment (₦)"
              hint={months ? `Repaid over ${plural(months, 'month')}` : undefined}
            >
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  value={v.monthlyInstalment}
                  onChange={(e) => setV({ ...v, monthlyInstalment: e.target.value })}
                />
              )}
            </Field>
          </div>
          <Field label="First repayment">
            {() => (
              <MonthPicker
                value={v.startMonth}
                onChange={(m) => setV({ ...v, startMonth: m })}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const Loans = () => {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const [status, setStatus] = useState('active');
  const loans = useLoans(status);
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Loan | null>(null);
  const cancel = useMutation({
    mutationFn: (l: Loan) => api.post(`/payroll/loans/${l._id}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payroll', 'loans'] });
      setCancelling(null);
      toast.success('Cancelled');
    },
    onError: (e) => toast.error(e.message),
  });
  const manage = can(session, 'payroll:manage');
  return (
    <>
      <FilterBar>
        <Field label="Show">
          {(p) => (
            <Select
              {...p}
              value={status}
              className="w-40"
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="active">Being repaid</option>
              <option value="repaid">Repaid</option>
              <option value="cancelled">Cancelled</option>
              <option value="all">All</option>
            </Select>
          )}
        </Field>
        {manage ? (
          <Button
            variant="primary"
            className="ml-auto self-end"
            onClick={() => setOpen(true)}
          >
            <Plus />
            Add loan or advance
          </Button>
        ) : null}
      </FilterBar>
      <Surface>
        {loans.isPending ? (
          <Skeleton className="m-5 h-20" />
        ) : loans.isError ? (
          <ErrorNote error={loans.error} onRetry={() => loans.refetch()} />
        ) : (
          <DataTable
            caption="Loans and advances"
            rows={loans.data}
            rowKey={(l) => l._id}
            empty={<EmptyState title="None here" />}
            columns={[
              {
                key: 'who',
                header: 'Person',
                cell: (l) => (
                  <span>
                    <span className="block font-[560]">
                      {typeof l.staff === 'object' ? l.staff.name : ''}
                    </span>
                    <span className="text-sm text-muted">
                      {l.kind === 'advance' ? 'Salary advance' : 'Loan'}
                      {l.description ? `: ${l.description}` : ''}
                    </span>
                  </span>
                ),
              },
              {
                key: 'amount',
                header: 'Amount',
                cell: (l) => formatNaira(l.principal),
                numeric: true,
                secondary: true,
              },
              {
                key: 'monthly',
                header: 'Monthly',
                cell: (l) => formatNaira(l.monthlyInstalment),
                numeric: true,
                secondary: true,
              },
              {
                key: 'from',
                header: 'From',
                cell: (l) => formatMonthKey(l.startMonth),
                secondary: true,
              },
              {
                key: 'left',
                header: 'Left to repay',
                cell: (l) => <span className="font-[560]">{formatNaira(l.balance)}</span>,
                numeric: true,
              },
              {
                key: 'actions',
                header: '',
                cell: (l) =>
                  manage && l.status === 'active' && !l.repayments.length ? (
                    <Button size="sm" variant="ghost" onClick={() => setCancelling(l)}>
                      Cancel
                    </Button>
                  ) : null,
              },
            ]}
          />
        )}
      </Surface>
      <LoanDialog open={open} onOpenChange={setOpen} />
      <ConfirmDialog
        open={Boolean(cancelling)}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this loan?"
        description="Nothing has been repaid yet, so no payroll is affected."
        confirmLabel="Cancel loan"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancelling && cancel.mutate(cancelling)}
      />
    </>
  );
};

// ===================== tax and statutory =====================

const ConfirmRules = ({ config }: { config: PayrollConfig }) => {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const confirm = useMutation({
    mutationFn: () => api.post(`/payroll/config/${config.version}/confirm`, { note }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: payrollKeys.config });
      toast.success(`Version ${config.version} confirmed`);
      setOpen(false);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <ShieldCheck />
        Confirm these rules
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Confirm the tax and statutory rules"
          description="Only confirm once your accountant has checked the bands and rates against current law. Payroll can’t be approved until you do."
          footer={
            <Button
              variant="primary"
              disabled={note.trim().length < 3}
              loading={confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              Confirm version {config.version}
            </Button>
          }
        >
          <Field
            label="Who checked them"
            hint="For example: Checked by Adaeze Nwosu, ACA, of Okafor & Co. on 3 Feb."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </DialogContent>
      </Dialog>
    </>
  );
};

const RulesDialog = ({
  base,
  open,
  onOpenChange,
}: {
  base: PayrollConfig;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const [v, setV] = useState<
    PayrollRules & { effectiveFrom: string; taxLawLabel: string }
  >(() => ({
    ...base,
    effectiveFrom: lagosNow().monthKey,
    taxLawLabel: base.taxLawLabel ?? '',
  }));
  useEffect(() => {
    if (open)
      setV({
        ...base,
        effectiveFrom: lagosNow().monthKey,
        taxLawLabel: base.taxLawLabel ?? '',
      });
  }, [open, base]);
  const save = useMutation({
    mutationFn: () =>
      api.post<{ message: string }>('/payroll/config', {
        effectiveFrom: v.effectiveFrom,
        taxLawLabel: v.taxLawLabel,
        payeBands: v.payeBands,
        reliefs: v.reliefs,
        pension: v.pension,
        nhf: v.nhf,
        nsitf: v.nsitf,
        overtime: v.overtime,
        defaultSplit: v.defaultSplit,
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: payrollKeys.config });
      toast.success(r.message, { duration: 8000 });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message, { duration: 8000 }),
  });
  const percent = (value: number, onChange: (n: number) => void, label: string) => (
    <Field label={label}>
      {(p) => (
        <Input
          {...p}
          type="number"
          step="0.01"
          min={0}
          max={100}
          value={Math.round(value * 10000) / 100}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
        />
      )}
    </Field>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(44rem,calc(100vw-2rem))]"
        title="Change the rules"
        description="Saves a new version. Past payroll keeps the rules it used. The new version needs confirming before payroll using it can be approved."
        footer={
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save as new version
          </Button>
        }
      >
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Applies from">
              {() => (
                <MonthPicker
                  value={v.effectiveFrom}
                  onChange={(m) => setV({ ...v, effectiveFrom: m })}
                />
              )}
            </Field>
            <Field label="Based on">
              {(p) => (
                <Input
                  {...p}
                  value={v.taxLawLabel}
                  onChange={(e) => setV({ ...v, taxLawLabel: e.target.value })}
                />
              )}
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-[560]">
              PAYE bands (yearly chargeable income)
            </legend>
            {v.payeBands.map((b, i) => (
              <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
                <Field
                  label={
                    i === v.payeBands.length - 1 ? 'Above the last limit' : 'Up to (₦)'
                  }
                >
                  {(p) =>
                    i === v.payeBands.length - 1 ? (
                      <Input {...p} value="No limit" disabled />
                    ) : (
                      <Input
                        {...p}
                        type="number"
                        min={0}
                        value={b.upTo ?? ''}
                        onChange={(e) =>
                          setV({
                            ...v,
                            payeBands: v.payeBands.map((x, j) =>
                              j === i ? { ...x, upTo: Number(e.target.value) } : x,
                            ),
                          })
                        }
                      />
                    )
                  }
                </Field>
                {percent(
                  b.rate,
                  (n) =>
                    setV({
                      ...v,
                      payeBands: v.payeBands.map((x, j) =>
                        j === i ? { ...x, rate: n } : x,
                      ),
                    }),
                  'Rate %',
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={v.payeBands.length <= 1 || i === v.payeBands.length - 1}
                  onClick={() =>
                    setV({ ...v, payeBands: v.payeBands.filter((_, j) => j !== i) })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              className="self-start"
              onClick={() => {
                const bands = [...v.payeBands];
                const last = bands.pop()!;
                const prev = bands.at(-1)?.upTo ?? 0;
                setV({
                  ...v,
                  payeBands: [
                    ...bands,
                    { upTo: prev + 1_000_000, rate: last.rate },
                    last,
                  ],
                });
              }}
            >
              Add a band
            </Button>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            {percent(
              v.pension.employeeRate,
              (n) => setV({ ...v, pension: { ...v.pension, employeeRate: n } }),
              'Pension, employee %',
            )}
            {percent(
              v.pension.employerRate,
              (n) => setV({ ...v, pension: { ...v.pension, employerRate: n } }),
              'Pension, employer %',
            )}
            {percent(
              v.nhf.rate,
              (n) => setV({ ...v, nhf: { ...v.nhf, rate: n } }),
              'NHF % of basic',
            )}
            {percent(
              v.nsitf.employerRate,
              (n) => setV({ ...v, nsitf: { ...v.nsitf, employerRate: n } }),
              'NSITF, employer %',
            )}
            {percent(
              v.reliefs.rentReliefRate,
              (n) => setV({ ...v, reliefs: { ...v.reliefs, rentReliefRate: n } }),
              'Rent relief % of rent',
            )}
            <Field label="Rent relief cap (₦)">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0}
                  value={v.reliefs.rentReliefCap}
                  onChange={(e) =>
                    setV({
                      ...v,
                      reliefs: { ...v.reliefs, rentReliefCap: Number(e.target.value) },
                    })
                  }
                />
              )}
            </Field>
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 font-[560]">
              Default split for people without a salary structure
            </legend>
            {percent(
              v.defaultSplit.basic,
              (n) => setV({ ...v, defaultSplit: { ...v.defaultSplit, basic: n } }),
              'Basic %',
            )}
            {percent(
              v.defaultSplit.housing,
              (n) => setV({ ...v, defaultSplit: { ...v.defaultSplit, housing: n } }),
              'Housing %',
            )}
            {percent(
              v.defaultSplit.transport,
              (n) => setV({ ...v, defaultSplit: { ...v.defaultSplit, transport: n } }),
              'Transport %',
            )}
          </fieldset>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 font-[560]">Overtime pay</legend>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-adire"
                checked={v.overtime.enabled}
                onChange={(e) =>
                  setV({ ...v, overtime: { ...v.overtime, enabled: e.target.checked } })
                }
              />
              Pay approved overtime
            </label>
            {v.overtime.enabled ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Times the hourly rate">
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      step="0.25"
                      min={1}
                      max={5}
                      value={v.overtime.multiplier}
                      onChange={(e) =>
                        setV({
                          ...v,
                          overtime: { ...v.overtime, multiplier: Number(e.target.value) },
                        })
                      }
                    />
                  )}
                </Field>
                <Field label="Hours in a working day">
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={1}
                      max={24}
                      value={v.overtime.hoursPerDay}
                      onChange={(e) =>
                        setV({
                          ...v,
                          overtime: {
                            ...v.overtime,
                            hoursPerDay: Number(e.target.value),
                          },
                        })
                      }
                    />
                  )}
                </Field>
              </div>
            ) : null}
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const Statutory = () => {
  const { data: session } = useSession();
  const versions = usePayrollConfig();
  const [editing, setEditing] = useState(false);
  if (versions.isPending) return <Skeleton className="h-60 w-full" />;
  if (versions.isError)
    return <ErrorNote error={versions.error} onRetry={() => versions.refetch()} />;
  const latest = versions.data[0];
  const manage = can(session, 'payroll:manage');
  return (
    <div className="flex flex-col gap-6">
      {!latest.confirmedAt ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-surface border border-late/40 bg-late-soft p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-late" aria-hidden />
            <span>
              <span className="block font-[560]">
                Version {latest.version} hasn’t been confirmed
              </span>
              <span className="text-sm">
                These are our reading of the law. Have your accountant check the PAYE
                bands and rates before the first real payroll. Payroll can’t be approved
                until they’re confirmed.
              </span>
            </span>
          </p>
          {manage ? <ConfirmRules config={latest} /> : null}
        </div>
      ) : null}
      <Surface aria-labelledby="rules">
        <SurfaceHeader
          id="rules"
          title={`Version ${latest.version}, from ${formatMonthKey(latest.effectiveFrom)}`}
          action={
            manage ? (
              <Button size="sm" onClick={() => setEditing(true)}>
                Change the rules
              </Button>
            ) : null
          }
        >
          {latest.taxLawLabel}
          {latest.confirmedAt
            ? `. Confirmed by ${latest.confirmedBy?.name} on ${formatDate(latest.confirmedAt)}${latest.confirmationNote ? `: “${latest.confirmationNote}”` : '.'}`
            : '.'}
        </SurfaceHeader>
        <div className="grid gap-6 p-5 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 font-[560]">PAYE bands (yearly)</h3>
            <ul className="divide-y divide-line rounded-control border border-line text-sm">
              {latest.payeBands.map((b, i) => {
                const from = i === 0 ? 0 : (latest.payeBands[i - 1].upTo ?? 0);
                return (
                  <li key={i} className="flex justify-between px-3 py-2">
                    <span>
                      {b.upTo === null
                        ? `Above ${formatNaira(from)}`
                        : i === 0
                          ? `First ${formatNaira(b.upTo)}`
                          : `${formatNaira(from)} to ${formatNaira(b.upTo)}`}
                    </span>
                    <span className="font-[560] tabular">{pct(b.rate)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <dl className="grid grid-cols-[minmax(0,12rem)_1fr] gap-x-4 gap-y-2 self-start text-sm">
            <dt className="text-muted">Pension</dt>
            <dd>
              {latest.pension.enabled
                ? `${pct(latest.pension.employeeRate)} employee, ${pct(latest.pension.employerRate)} employer, of basic + housing + transport`
                : 'Off'}
            </dd>
            <dt className="text-muted">National Housing Fund</dt>
            <dd>{latest.nhf.enabled ? `${pct(latest.nhf.rate)} of basic` : 'Off'}</dd>
            <dt className="text-muted">NSITF</dt>
            <dd>
              {latest.nsitf.enabled
                ? `${pct(latest.nsitf.employerRate)} of gross, paid by the company`
                : 'Off'}
            </dd>
            <dt className="text-muted">Reliefs</dt>
            <dd>
              {[
                latest.reliefs.pensionDeductible && 'pension',
                latest.reliefs.nhfDeductible && 'NHF',
              ]
                .filter(Boolean)
                .join(' and ')}{' '}
              before tax; rent relief {pct(latest.reliefs.rentReliefRate)} of declared
              rent, up to {formatNaira(latest.reliefs.rentReliefCap)}
            </dd>
            <dt className="text-muted">Overtime</dt>
            <dd>
              {latest.overtime.enabled
                ? `${latest.overtime.multiplier}× the hourly rate`
                : 'Not paid'}
            </dd>
            <dt className="text-muted">Default split</dt>
            <dd>
              Basic {pct(latest.defaultSplit.basic)}, housing{' '}
              {pct(latest.defaultSplit.housing)}, transport{' '}
              {pct(latest.defaultSplit.transport)}
            </dd>
          </dl>
        </div>
      </Surface>
      {versions.data.length > 1 ? (
        <Surface aria-labelledby="history">
          <SurfaceHeader id="history" title="Earlier versions" />
          <ul className="divide-y divide-line text-sm">
            {versions.data.slice(1).map((c) => (
              <li
                key={c._id}
                className="flex flex-wrap justify-between gap-2 px-5 py-2.5"
              >
                <span>
                  Version {c.version}, from {formatMonthKey(c.effectiveFrom)}
                </span>
                <span className="text-muted">
                  {c.confirmedAt
                    ? `Confirmed by ${c.confirmedBy?.name}`
                    : 'Not confirmed'}
                </span>
              </li>
            ))}
          </ul>
        </Surface>
      ) : null}
      <RulesDialog base={latest} open={editing} onOpenChange={setEditing} />
    </div>
  );
};

// ===================== penalties =====================

const Deductions = ({ month }: { month: string }) => {
  const records = useQuery({
    queryKey: ['admin', 'payroll', 'deductions', month],
    queryFn: async () =>
      (
        await api.get<{
          records: Array<{
            _id: string;
            date: string;
            amount: number;
            reason: string;
            staff?: { name: string } | null;
          }>;
        }>('/payroll/salary-history', { month })
      ).records,
  });
  const total = records.data?.reduce((s, r) => s + r.amount, 0) ?? 0;
  return (
    <Surface>
      {records.isPending ? (
        <Skeleton className="m-5 h-12" />
      ) : records.isError ? (
        <ErrorNote error={records.error} onRetry={() => records.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Penalties"
            rows={records.data}
            rowKey={(r) => r._id}
            empty={<EmptyState title={`No penalties in ${formatMonthKey(month)}`} />}
            columns={[
              {
                key: 'who',
                header: 'Person',
                cell: (r) => (
                  <span className="font-[560]">{r.staff?.name ?? 'Removed'}</span>
                ),
              },
              { key: 'day', header: 'Day', cell: (r) => formatWorkDay(r.date) },
              { key: 'reason', header: 'Reason', cell: (r) => r.reason, secondary: true },
              {
                key: 'amount',
                header: 'Amount',
                cell: (r) => formatNaira(r.amount),
                numeric: true,
              },
            ]}
          />
          {records.data.length ? (
            <p className="flex justify-between border-t border-line px-5 py-3 font-[560]">
              <span>{plural(records.data.length, 'penalty', 'penalties')}</span>
              <span className="tabular">{formatNaira(total)}</span>
            </p>
          ) : null}
        </>
      )}
    </Surface>
  );
};

// ===================== page =====================

export const PayrollPage = () => {
  const [params, setParams] = useSearchParams();
  const tab =
    params.get('tab') === 'deductions' ? 'penalties' : (params.get('tab') ?? 'runs');
  const [month, setMonth] = useState(lagosNow().monthKey);
  return (
    <>
      <PageHeader
        title="Payroll"
        description="Monthly payroll, loans and advances, and the tax and statutory rules it uses."
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = new URLSearchParams(params);
          if (v === 'runs') next.delete('tab');
          else next.set('tab', v);
          setParams(next, { replace: true });
        }}
      >
        <TabsList>
          <Tab value="runs">Payroll runs</Tab>
          <Tab value="loans">Loans and advances</Tab>
          <Tab value="rules">Tax and statutory</Tab>
          <Tab value="penalties">Penalties</Tab>
        </TabsList>
        <TabsContent value="runs">
          <Runs />
        </TabsContent>
        <TabsContent value="loans">
          <Loans />
        </TabsContent>
        <TabsContent value="rules">
          <Statutory />
        </TabsContent>
        <TabsContent value="penalties">
          <div className="mb-4 flex justify-end">
            <MonthPicker value={month} onChange={setMonth} max={lagosNow().monthKey} />
          </div>
          <Deductions month={month} />
          <p className="mt-3 text-sm text-muted">
            Lateness and absence penalties go into that month’s payroll. To correct one,
            approve an attendance fix or leave for the day; see{' '}
            <Link to="/admin/time" className="text-adire underline underline-offset-2">
              Working time
            </Link>
            .
          </p>
        </TabsContent>
      </Tabs>
    </>
  );
};
