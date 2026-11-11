import { useState } from 'react';
import { Eye, EyeOff, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { useSession } from '@/features/auth/session';
import {
  formatDate,
  formatMonthKey,
  formatNaira,
  formatWorkDay,
  lagosNow,
} from '@/lib/format';
import type { Payroll } from '@/lib/types';
import { useMyDeductions, useMyPayrolls } from './hooks';

/** Pay is private: amounts are hidden until the person chooses to show them. */
const useHidden = () => {
  const [hidden, setHidden] = useState(true);
  const money = (n?: number | null) => (hidden ? '₦ ••••••' : formatNaira(n));
  const toggle = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => setHidden((h) => !h)}
      aria-pressed={!hidden}
    >
      {hidden ? <Eye /> : <EyeOff />}
      {hidden ? 'Show amounts' : 'Hide amounts'}
    </Button>
  );
  return { money, toggle };
};

const Payslip = ({ payroll, onClose }: { payroll: Payroll; onClose: () => void }) => {
  const { data: session } = useSession();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Payslip for ${formatMonthKey(payroll.month)}`}
        description={session?.user.name}
        footer={
          <Button onClick={() => window.print()}>
            <Printer />
            Print
          </Button>
        }
      >
        <div className="flex flex-col gap-4 print:text-black">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-line">
              <tr>
                <th scope="row" className="py-2.5 text-left font-normal text-muted">
                  Base salary
                </th>
                <td className="py-2.5 text-right tabular">
                  {formatNaira(payroll.baseSalary)}
                </td>
              </tr>
              {(payroll.deductionBreakdown ?? []).map((d, i) => (
                <tr key={i}>
                  <th scope="row" className="py-2.5 text-left font-normal">
                    {d.reason}
                    <span className="block text-xs text-muted">
                      {formatWorkDay(d.date)}
                    </span>
                  </th>
                  <td className="py-2.5 text-right text-absent tabular">
                    −{formatNaira(d.amount)}
                  </td>
                </tr>
              ))}
              {payroll.totalDeductions && !payroll.deductionBreakdown?.length ? (
                <tr>
                  <th scope="row" className="py-2.5 text-left font-normal">
                    Deductions
                  </th>
                  <td className="py-2.5 text-right text-absent tabular">
                    −{formatNaira(payroll.totalDeductions)}
                  </td>
                </tr>
              ) : null}
              <tr className="text-base">
                <th scope="row" className="py-3 text-left font-bold">
                  Net pay
                </th>
                <td className="py-3 text-right font-bold tabular">
                  {formatNaira(payroll.netSalary)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="text-sm text-muted">
            {payroll.status === 'paid'
              ? `Paid ${formatDate(payroll.paidAt)}${payroll.paymentMethod && payroll.paymentMethod !== 'N/A' ? ` by ${payroll.paymentMethod.toLowerCase()}` : ''}.`
              : 'Not paid yet. Finance marks it paid once the transfer is made.'}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const PayPage = () => {
  const { data: session } = useSession();
  const payrolls = useMyPayrolls();
  const deductions = useMyDeductions();
  const [open, setOpen] = useState<Payroll | null>(null);
  const { money, toggle } = useHidden();
  const month = lagosNow().monthKey;
  const base = session?.user.salary ?? 0;
  const soFar = deductions.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Pay"
        description="Your payslips, and penalties recorded this month."
        actions={toggle}
      />

      <section aria-labelledby="this-month" className="mb-8 flex flex-col gap-4">
        <h2 id="this-month" className="font-bold">
          {formatMonthKey(month)} so far
        </h2>
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <div>
            <dt className="text-sm text-muted">Base salary</dt>
            <dd className="text-2xl font-[500] tabular">{money(base)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Deductions so far</dt>
            <dd className="text-2xl font-[500] tabular text-absent">
              {deductions.isPending ? '…' : money(soFar)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Estimated net pay</dt>
            <dd className="text-2xl font-[500] tabular">
              {money(Math.max(0, base - soFar))}
            </dd>
          </div>
        </dl>
        {deductions.data?.items.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {deductions.data.items.map((d, i) => (
              <li
                key={i}
                className="flex justify-between gap-4 border-b border-line py-1.5 last:border-0"
              >
                <span>
                  {d.reason} <span className="text-muted">({formatWorkDay(d.date)})</span>
                </span>
                <span className="tabular text-absent">−{money(d.amount)}</span>
              </li>
            ))}
          </ul>
        ) : deductions.data ? (
          <p className="text-sm text-muted">No penalties this month.</p>
        ) : null}
      </section>

      <Surface aria-labelledby="payslips">
        <SurfaceHeader id="payslips" title="Payslips" />
        {payrolls.isPending ? (
          <div className="p-5">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : payrolls.isError ? (
          <ErrorNote error={payrolls.error} onRetry={() => payrolls.refetch()} />
        ) : !payrolls.data.length ? (
          <EmptyState title="No payslips yet">
            Payslips appear after Finance runs payroll for the month.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {payrolls.data.map((p) => (
              <li key={p._id}>
                <button
                  type="button"
                  onClick={() => setOpen(p)}
                  className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-[560]">{formatMonthKey(p.month)}</span>
                    <span className="text-sm text-muted">
                      {p.totalDeductions
                        ? `${money(p.totalDeductions)} deducted`
                        : 'No deductions'}
                    </span>
                  </span>
                  <span className="font-[560] tabular">{money(p.netSalary)}</span>
                  <StatusBadge status={p.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Surface>
      {open ? <Payslip payroll={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
};
