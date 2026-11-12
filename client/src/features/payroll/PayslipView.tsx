import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { formatDate, formatMonthKey, formatNaira, formatWorkDay } from '@/lib/format';
import type { PayLine, Payroll } from '@/lib/types';
import { downloadFile } from './hooks';

const Rows = ({ lines, negative }: { lines: PayLine[]; negative?: boolean }) => (
  <>
    {lines.map((l, i) => (
      <tr key={`${l.code}-${i}`}>
        <th scope="row" className="py-2 text-left font-normal">
          {l.label}
          {l.taxable === false ? (
            <span className="block text-xs text-muted">Not taxed</span>
          ) : null}
        </th>
        <td
          className={`py-2 text-right tabular ${negative || l.amount < 0 ? 'text-absent' : ''}`}
        >
          {negative ? '−' : ''}
          {formatNaira(Math.abs(l.amount))}
        </td>
      </tr>
    ))}
  </>
);

/** A payslip: earnings, deductions, net, employer contributions, PDF. */
export const PayslipDialog = ({
  payroll,
  onClose,
  name,
}: {
  payroll: Payroll;
  onClose: () => void;
  name?: string;
}) => {
  const [busy, setBusy] = useState(false);
  const itemised = Boolean(payroll.earnings?.length);
  const final = !payroll.run || payroll.locked;
  const pdf = async () => {
    setBusy(true);
    try {
      await downloadFile(
        `/payroll/payslips/${payroll._id}/pdf`,
        `payslip-${payroll.month}.pdf`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Payslip for ${formatMonthKey(payroll.month)}`}
        description={name ?? payroll.snapshot?.name}
        footer={
          final ? (
            <Button loading={busy} onClick={pdf}>
              <Download />
              Download PDF
            </Button>
          ) : null
        }
      >
        <div className="flex flex-col gap-4">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-line">
              {itemised ? (
                <>
                  <tr>
                    <th
                      colSpan={2}
                      scope="colgroup"
                      className="pb-1 pt-0 text-left font-[560]"
                    >
                      Earnings
                    </th>
                  </tr>
                  <Rows lines={payroll.earnings!} />
                  <tr>
                    <th scope="row" className="py-2.5 text-left font-[560]">
                      Gross pay
                    </th>
                    <td className="py-2.5 text-right font-[560] tabular">
                      {formatNaira(payroll.baseSalary)}
                    </td>
                  </tr>
                  <tr>
                    <th
                      colSpan={2}
                      scope="colgroup"
                      className="pb-1 pt-4 text-left font-[560]"
                    >
                      Deductions
                    </th>
                  </tr>
                  <Rows lines={payroll.deductions ?? []} negative />
                </>
              ) : (
                <>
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
                </>
              )}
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
          {payroll.employer?.length ? (
            <div className="rounded-control bg-surface-2 p-3 text-sm">
              <p className="mb-1 text-muted">Paid by the company on top of salary:</p>
              {payroll.employer.map((l) => (
                <p key={l.code} className="flex justify-between">
                  <span>{l.label}</span>
                  <span className="tabular">{formatNaira(l.amount)}</span>
                </p>
              ))}
            </div>
          ) : null}
          {payroll.warnings?.length ? (
            <p className="text-sm text-late">{payroll.warnings.join(' ')}</p>
          ) : null}
          <p className="text-sm text-muted">
            {payroll.status === 'paid'
              ? `Paid ${formatDate(payroll.paidAt)}${payroll.paymentMethod && payroll.paymentMethod !== 'N/A' ? ` by ${payroll.paymentMethod.toLowerCase()}` : ''}.`
              : final
                ? 'Approved. It’s marked paid once the transfer is made.'
                : 'Draft: figures can still change.'}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
};
