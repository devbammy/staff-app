import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Select } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DataTable,
  MonthPicker,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import {
  formatMonthKey,
  formatNaira,
  formatWorkDay,
  lagosNow,
  plural,
} from '@/lib/format';
import type { Payroll, Staff } from '@/lib/types';
import { deptName, useStaffOptions } from './hooks';

const previousMonth = () => {
  const [y, m] = lagosNow().monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

interface Row {
  person: Staff;
  payroll?: Payroll;
}

const MarkPaid = ({
  payroll,
  name,
  onClose,
}: {
  payroll: Payroll;
  name: string;
  onClose: () => void;
}) => {
  const qc = useQueryClient();
  const [method, setMethod] = useState('Bank Transfer');
  const pay = useMutation({
    mutationFn: () => api.put(`/payroll/${payroll._id}/pay`, { paymentMethod: method }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'payroll'] });
      toast.success(`Marked paid for ${name}`);
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Mark ${name}’s pay as paid?`}
        description={`${formatNaira(payroll.netSalary)} for ${formatMonthKey(payroll.month)}. This can’t be undone.`}
        footer={
          <Button variant="primary" loading={pay.isPending} onClick={() => pay.mutate()}>
            Mark as paid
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
  );
};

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
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : records.isError ? (
        <ErrorNote error={records.error} onRetry={() => records.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Deductions"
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

export const PayrollPage = () => {
  const qc = useQueryClient();
  const { data: session } = useSession();
  const [params] = useSearchParams();
  const [month, setMonth] = useState(previousMonth());
  const [tab, setTab] = useState(
    params.get('tab') === 'deductions' ? 'deductions' : 'pay',
  );
  const [paying, setPaying] = useState<Row | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const manage = can(session, 'payroll:manage');
  const people = useStaffOptions();
  const payrolls = useQuery({
    queryKey: ['admin', 'payroll', 'month', month],
    queryFn: async () =>
      (await api.get<{ payrolls: Payroll[] }>('/payroll/all', { month })).payrolls,
  });

  const rows: Row[] = useMemo(() => {
    const byStaff = new Map(
      (payrolls.data ?? []).map((p) => [
        typeof p.staff === 'object' && p.staff ? p.staff._id : String(p.staff),
        p,
      ]),
    );
    return (people.data ?? [])
      .filter((s) => s.role !== 'admin')
      .map((person) => ({ person, payroll: byStaff.get(person._id) }))
      .sort(
        (a, b) =>
          Number(Boolean(a.payroll)) - Number(Boolean(b.payroll)) ||
          a.person.name.localeCompare(b.person.name),
      );
  }, [people.data, payrolls.data]);

  const missing = rows.filter((r) => !r.payroll);
  const unpaid = rows.filter((r) => r.payroll?.status === 'pending');
  const totalNet = rows.reduce((s, r) => s + (r.payroll?.netSalary ?? 0), 0);

  const generateOne = useMutation({
    mutationFn: (staffId: string) => api.post('/payroll/generate', { staffId, month }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'payroll'] }),
    onError: (e) => toast.error(e.message),
  });

  const generateAll = async () => {
    setProgress({ done: 0, total: missing.length });
    let failed = 0;
    for (const [i, r] of missing.entries()) {
      try {
        await api.post('/payroll/generate', { staffId: r.person._id, month });
      } catch {
        failed += 1;
      }
      setProgress({ done: i + 1, total: missing.length });
    }
    await qc.invalidateQueries({ queryKey: ['admin', 'payroll'] });
    setProgress(null);
    if (failed)
      toast.error(
        `${plural(failed, 'payroll')} could not be generated. Try those again.`,
      );
    else
      toast.success(
        `Payroll generated for ${plural(missing.length, 'person', 'people')}`,
      );
  };

  const loading = people.isPending || payrolls.isPending;

  return (
    <>
      <PageHeader
        title="Payroll"
        description="Net pay is base salary minus that month’s late and absence penalties."
        actions={
          <MonthPicker value={month} onChange={setMonth} max={lagosNow().monthKey} />
        }
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <Tab value="pay">Pay</Tab>
          <Tab value="deductions">Deductions</Tab>
        </TabsList>
        <TabsContent value="pay">
          {!loading ? (
            <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <dl className="flex flex-wrap gap-x-8 gap-y-2">
                <div>
                  <dt className="text-sm text-muted">Net pay generated</dt>
                  <dd className="text-2xl font-[500] tabular">{formatNaira(totalNet)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Not generated</dt>
                  <dd className="text-2xl font-[500] tabular">{missing.length}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Generated, not paid</dt>
                  <dd className="text-2xl font-[500] tabular">{unpaid.length}</dd>
                </div>
              </dl>
              {manage && missing.length ? (
                <Button
                  variant="primary"
                  loading={Boolean(progress)}
                  onClick={generateAll}
                >
                  {progress
                    ? `Generating ${progress.done} of ${progress.total}`
                    : `Generate for ${plural(missing.length, 'person', 'people')}`}
                </Button>
              ) : null}
            </div>
          ) : null}
          <Surface>
            {loading ? (
              <div className="p-5">
                <Skeleton className="h-24 w-full" />
              </div>
            ) : payrolls.isError ? (
              <ErrorNote error={payrolls.error} onRetry={() => payrolls.refetch()} />
            ) : (
              <DataTable
                caption={`Payroll for ${formatMonthKey(month)}`}
                rows={rows}
                rowKey={(r) => r.person._id}
                empty={<EmptyState title="No active staff" />}
                columns={[
                  {
                    key: 'who',
                    header: 'Person',
                    cell: (r) => (
                      <span>
                        <span className="block font-[560]">{r.person.name}</span>
                        <span className="text-sm text-muted">
                          {deptName(r.person.department) ?? 'No department'}
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: 'base',
                    header: 'Base',
                    cell: (r) => formatNaira(r.payroll?.baseSalary ?? r.person.salary),
                    numeric: true,
                    secondary: true,
                  },
                  {
                    key: 'ded',
                    header: 'Deductions',
                    cell: (r) =>
                      r.payroll
                        ? r.payroll.totalDeductions
                          ? `−${formatNaira(r.payroll.totalDeductions)}`
                          : '—'
                        : '',
                    numeric: true,
                    secondary: true,
                  },
                  {
                    key: 'net',
                    header: 'Net pay',
                    cell: (r) =>
                      r.payroll ? (
                        <span className="font-[560]">
                          {formatNaira(r.payroll.netSalary)}
                        </span>
                      ) : (
                        ''
                      ),
                    numeric: true,
                  },
                  {
                    key: 'action',
                    header: 'Status',
                    className: 'text-right',
                    cell: (r) =>
                      !r.payroll ? (
                        manage ? (
                          <Button
                            size="sm"
                            loading={
                              generateOne.isPending &&
                              generateOne.variables === r.person._id
                            }
                            disabled={Boolean(progress)}
                            onClick={() =>
                              generateOne.mutate(r.person._id, {
                                onSuccess: () =>
                                  toast.success(`Payroll generated for ${r.person.name}`),
                              })
                            }
                          >
                            Generate
                          </Button>
                        ) : (
                          <span className="text-sm text-muted">Not generated</span>
                        )
                      ) : r.payroll.status === 'pending' && manage ? (
                        <Button size="sm" onClick={() => setPaying(r)}>
                          Mark paid
                        </Button>
                      ) : (
                        <StatusBadge status={r.payroll.status} />
                      ),
                  },
                ]}
              />
            )}
          </Surface>
        </TabsContent>
        <TabsContent value="deductions">
          <Deductions month={month} />
        </TabsContent>
      </Tabs>
      {paying?.payroll ? (
        <MarkPaid
          payroll={paying.payroll}
          name={paying.person.name}
          onClose={() => setPaying(null)}
        />
      ) : null}
    </>
  );
};
