import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Paperclip, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
} from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { FilterBar, PageHeader } from '@/components/ui/page';
import {
  formatDate,
  formatMonthKey,
  formatNaira,
  formatWorkDate,
  plural,
} from '@/lib/format';
import { useSession } from '@/features/auth/session';
import {
  EXPENSE_CATEGORY,
  useAllClaims,
  useClaim,
  useExpenseMutation,
  useMyClaims,
  useTeamClaims,
  type Claim,
  type ClaimRow,
  type ClaimStatus,
} from './hooks';

const TONE: Record<ClaimStatus, Tone> = {
  draft: 'neutral',
  pending: 'late',
  approved: 'adire',
  rejected: 'absent',
  paid: 'ontime',
  cancelled: 'neutral',
};
export const ClaimBadge = ({ c }: { c: Pick<Claim, 'status' | 'stage'> }) => (
  <Badge tone={TONE[c.status]}>
    {c.status === 'pending'
      ? c.stage === 'manager'
        ? 'With your manager'
        : 'With finance'
      : {
          draft: 'Draft',
          approved: 'Approved',
          rejected: 'Not approved',
          paid: 'Paid',
          cancelled: 'Cancelled',
          pending: '',
        }[c.status]}
  </Badge>
);
const nameOf = (v: unknown) =>
  typeof v === 'object' && v && 'name' in v ? String((v as { name: string }).name) : '';

// ======================= my claims =======================

export const MyExpensesPage = () => {
  const q = useMyClaims();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState(false);
  const create = useExpenseMutation(
    () => api.post<{ claim: Claim }>('/expenses', { title }),
    undefined,
    (r) => navigate(`/expenses/${r.claim._id}`),
  );
  return (
    <>
      <PageHeader
        title="Expenses"
        description="Claim back what you spent for work. Approved claims are paid with your salary."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            New claim
          </Button>
        }
      />
      <Surface>
        {q.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.length ? (
          <ul className="divide-y divide-line">
            {q.data.map((c) => (
              <li key={c._id}>
                <Link
                  to={`/expenses/${c._id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-surface-2"
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="font-[560]">{c.title}</span>
                    <span className="text-sm text-muted">
                      {c.lines.length} item{c.lines.length === 1 ? '' : 's'} ·{' '}
                      {c.status === 'approved' && c.payMonth
                        ? `paid with ${formatMonthKey(c.payMonth)} salary`
                        : c.status === 'paid'
                          ? `paid ${formatDate(c.paidAt)}`
                          : formatDate(c.submittedAt ?? c.createdAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="tabular font-[560]">{formatNaira(c.total)}</span>
                    <ClaimBadge c={c} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No claims yet"
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                New claim
              </Button>
            }
          >
            Spent your own money on work? Start a claim, add each expense with its
            receipt, and send it.
          </EmptyState>
        )}
      </Surface>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="New claim"
          description="Give it a name; you’ll add the expenses next."
          footer={
            <>
              <DialogClose asChild>
                <Button>Cancel</Button>
              </DialogClose>
              <Button
                variant="primary"
                disabled={!title.trim()}
                loading={create.isPending}
                onClick={() => create.mutate(undefined)}
              >
                Start claim
              </Button>
            </>
          }
        >
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                value={title}
                placeholder="For example: Abuja client visit"
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
        </DialogContent>
      </Dialog>
    </>
  );
};

// ======================= one claim =======================

const AddLine = ({ claimId }: { claimId: string }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({
    date: today,
    category: 'transport',
    description: '',
    amount: '',
  });
  const [file, setFile] = useState<File | null>(null);
  const add = useExpenseMutation(
    () => {
      const body = new FormData();
      for (const [k, v] of Object.entries(f)) body.append(k, v);
      if (file) body.append('receipt', file);
      return api.post(`/expenses/${claimId}/lines`, body);
    },
    'Added',
    () => {
      setF({ ...f, description: '', amount: '' });
      setFile(null);
    },
  );
  const amount = Number(f.amount.replace(/[,\s]/g, ''));
  return (
    <div className="flex flex-col gap-3 border-t border-line p-5">
      <h3 className="font-[560]">Add an expense</h3>
      <div className="grid gap-3 sm:grid-cols-[9rem_12rem_1fr_9rem]">
        <Field label="Date">
          {(p) => (
            <Input
              {...p}
              type="date"
              max={today}
              value={f.date}
              onChange={(e) => setF({ ...f, date: e.target.value })}
            />
          )}
        </Field>
        <Field label="Type">
          {(p) => (
            <Select
              {...p}
              value={f.category}
              onChange={(e) => setF({ ...f, category: e.target.value })}
            >
              {Object.entries(EXPENSE_CATEGORY).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="What for">
          {(p) => (
            <Input
              {...p}
              value={f.description}
              placeholder="Uber to client office"
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          )}
        </Field>
        <Field label="Amount (₦)">
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Field label="Receipt" hint="Photo or PDF. Needed for larger amounts.">
        {(p) => (
          <Input
            {...p}
            type="file"
            accept="image/*,.pdf,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      <div>
        <Button
          disabled={!f.description.trim() || !(amount > 0)}
          loading={add.isPending}
          onClick={() => add.mutate(undefined)}
        >
          <Plus />
          Add expense
        </Button>
      </div>
    </div>
  );
};

const Decide = ({
  claim,
  isFinance,
  nextMonth,
}: {
  claim: Claim;
  isFinance: boolean;
  nextMonth: string | null;
}) => {
  const [note, setNote] = useState('');
  const [month, setMonth] = useState(nextMonth ?? '');
  const decide = useExpenseMutation(
    (decision: 'approved' | 'rejected') =>
      api.post(`/expenses/${claim._id}/decision`, {
        decision,
        note: note || null,
        payMonth: isFinance ? month || null : null,
      }),
    (d) =>
      d === 'rejected'
        ? 'Claim rejected'
        : isFinance
          ? `Approved. It’s on the ${formatMonthKey(month)} payroll.`
          : 'Approved. Finance has it now.',
  );
  return (
    <Surface className="flex flex-col gap-4 p-5">
      <h2 className="font-[560]">Your decision</h2>
      {isFinance ? (
        <Field
          label="Pay with salary for"
          hint="Only months whose payroll isn’t approved yet."
        >
          {(p) => (
            <Input
              {...p}
              type="month"
              className="w-48"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          )}
        </Field>
      ) : null}
      <Field label="Note (needed to reject)">
        {(p) => (
          <Textarea
            {...p}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          loading={decide.isPending && decide.variables === 'approved'}
          onClick={() => decide.mutate('approved')}
        >
          Approve {formatNaira(claim.total)}
        </Button>
        <Button
          variant="danger"
          disabled={!note.trim()}
          loading={decide.isPending && decide.variables === 'rejected'}
          onClick={() => decide.mutate('rejected')}
        >
          Reject
        </Button>
      </div>
    </Surface>
  );
};

export const ClaimPage = () => {
  const { id = '' } = useParams();
  const q = useClaim(id);
  const me = useSession().data?.user._id;
  const [confirm, setConfirm] = useState<null | 'submit' | 'cancel'>(null);
  const act = useExpenseMutation(
    (what: 'submit' | 'cancel') => api.post(`/expenses/${id}/${what}`),
    (w) => (w === 'submit' ? 'Sent for approval' : 'Claim cancelled'),
    () => setConfirm(null),
  );
  const remove = useExpenseMutation(
    (lineId: string) => api.delete(`/expenses/${id}/lines/${lineId}`),
    'Removed',
  );
  const openReceipt = async (lineId: string) => {
    try {
      const { url } = await api.get<{ url: string }>(
        `/expenses/${id}/lines/${lineId}/receipt`,
      );
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { claim: c, canDecide, isFinance, nextMonth } = q.data;
  const mine = (typeof c.staff === 'object' ? c.staff._id : c.staff) === me;
  const draft = mine && c.status === 'draft';
  return (
    <>
      <PageHeader
        back={
          <Link
            to={
              mine
                ? '/staff/expenses'
                : isFinance
                  ? '/admin/expenses'
                  : '/staff/team-approvals?tab=expenses'
            }
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            {mine ? 'My expenses' : 'Expenses'}
          </Link>
        }
        title={c.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <ClaimBadge c={c} />
            {!mine ? `${nameOf(c.staff)} · ` : ''}
            {formatNaira(c.total)}
            {c.payMonth && c.status !== 'rejected'
              ? ` · paid with ${formatMonthKey(c.payMonth)} salary`
              : ''}
          </span>
        }
        actions={
          mine && ['draft', 'pending'].includes(c.status) ? (
            <>
              <Button variant="danger" onClick={() => setConfirm('cancel')}>
                Cancel claim
              </Button>
              {draft ? (
                <Button
                  variant="primary"
                  disabled={!c.lines.length}
                  onClick={() => setConfirm('submit')}
                >
                  Send for approval
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      <div className="flex flex-col gap-6">
        <Surface>
          <SurfaceHeader title="Expenses" />
          {c.lines.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-line text-left text-muted">
                    <th className="px-5 py-2 font-normal">Date</th>
                    <th className="px-3 py-2 font-normal">What for</th>
                    <th className="px-3 py-2 font-normal">Receipt</th>
                    <th className="px-3 py-2 text-right font-normal">Amount</th>
                    {draft ? <th className="w-12 px-3 py-2" /> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {c.lines.map((l) => (
                    <tr key={l._id}>
                      <td className="px-5 py-3 whitespace-nowrap">
                        {formatWorkDate(l.date)}
                      </td>
                      <td className="px-3 py-3">
                        {l.description}
                        <span className="block text-xs text-muted">
                          {EXPENSE_CATEGORY[l.category] ?? l.category}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {l.receipt ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openReceipt(l._id)}
                          >
                            <Paperclip />
                            View
                          </Button>
                        ) : (
                          <span className="text-muted">None</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular">
                        {formatNaira(l.amount)}
                      </td>
                      {draft ? (
                        <td className="px-3 py-3">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Remove ${l.description}`}
                            onClick={() => remove.mutate(l._id)}
                          >
                            <Trash2 />
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line font-[560]">
                    <td className="px-5 py-3" colSpan={3}>
                      Total
                    </td>
                    <td className="px-3 py-3 text-right tabular">
                      {formatNaira(c.total)}
                    </td>
                    {draft ? <td /> : null}
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <p className="px-5 pb-5 text-sm text-muted">No expenses yet.</p>
          )}
          {draft ? <AddLine claimId={c._id} /> : null}
        </Surface>
        {canDecide ? (
          <Decide claim={c} isFinance={isFinance} nextMonth={nextMonth} />
        ) : null}
        {c.approvals.length || c.submittedAt ? (
          <Surface className="p-5">
            <h2 className="mb-3 font-[560]">History</h2>
            <ol className="flex flex-col gap-2 border-l-2 border-line pl-4 text-sm">
              {c.submittedAt ? <li>Sent {formatDate(c.submittedAt)}</li> : null}
              {c.approvals.map((a, i) => (
                <li key={i}>
                  {a.decision === 'approved' ? 'Approved' : 'Rejected'} by {a.by?.name} (
                  {a.level === 'manager' ? 'manager' : 'finance'}), {formatDate(a.at)}
                  {a.note ? <span className="block text-muted">“{a.note}”</span> : null}
                </li>
              ))}
              {c.paidAt ? <li>Paid {formatDate(c.paidAt)}</li> : null}
            </ol>
          </Surface>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm === 'submit'
            ? `Send ${formatNaira(c.total)} for approval?`
            : 'Cancel this claim?'
        }
        description={
          confirm === 'submit'
            ? 'Your line manager approves it first, then finance. You can’t change it after sending.'
            : 'It won’t be paid. You can start a new claim any time.'
        }
        confirmLabel={confirm === 'submit' ? 'Send for approval' : 'Cancel claim'}
        danger={confirm === 'cancel'}
        loading={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
      />
    </>
  );
};

// ======================= approvers =======================

const ClaimRows = ({
  rows,
  showManager,
}: {
  rows: ClaimRow[];
  showManager?: boolean;
}) => (
  <ul className="divide-y divide-line">
    {rows.map((c) => (
      <li key={c._id}>
        <Link
          to={`/expenses/${c._id}`}
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-surface-2"
        >
          <span className="flex flex-col gap-0.5">
            <span className="font-[560]">{nameOf(c.staff)}</span>
            <span className="text-sm text-muted">
              {c.title} · {formatDate(c.submittedAt)}
              {showManager && nameOf(c.manager) ? ` · manager ${nameOf(c.manager)}` : ''}
              {c.payMonth && ['approved', 'paid'].includes(c.status)
                ? ` · ${formatMonthKey(c.payMonth)} payroll`
                : ''}
            </span>
          </span>
          <span className="flex items-center gap-3">
            <span className="tabular font-[560]">{formatNaira(c.total)}</span>
            <ClaimBadge c={c} />
          </span>
        </Link>
      </li>
    ))}
  </ul>
);

/** Team leads: claims waiting for them (a tab in Approvals). */
export const TeamExpenseApprovals = () => {
  const q = useTeamClaims();
  if (q.isPending) return <Skeleton className="h-24 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const waiting = q.data.filter((c) => c.status === 'pending' && c.stage === 'manager');
  const rest = q.data.filter((c) => !waiting.includes(c));
  return (
    <div className="flex flex-col gap-6">
      <Surface>
        <SurfaceHeader title="Waiting for you" />
        {waiting.length ? (
          <ClaimRows rows={waiting} />
        ) : (
          <EmptyState title="Nothing to approve" />
        )}
      </Surface>
      {rest.length ? (
        <Surface>
          <SurfaceHeader title="Earlier" />
          <ClaimRows rows={rest.slice(0, 30)} />
        </Surface>
      ) : null}
    </div>
  );
};

/** Finance and HR: every claim, with totals. */
export const ExpensesAdminPage = () => {
  const [status, setStatus] = useState('finance');
  const [month, setMonth] = useState('');
  const q = useAllClaims(status, month);
  const t = q.data?.totals ?? {};
  const stat = (label: string, key: string) => (
    <div className="flex flex-col gap-0.5">
      <span className="text-sm text-muted">{label}</span>
      <span className="text-xl font-bold tabular">{formatNaira(t[key]?.total ?? 0)}</span>
      <span className="text-xs text-muted">{plural(t[key]?.count ?? 0, 'claim')}</span>
    </div>
  );
  return (
    <>
      <PageHeader
        title="Expenses"
        description="Claims from staff. Approved claims are paid as untaxed reimbursements in payroll."
      />
      <Surface className="mb-6 grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
        {stat('With managers', 'pending_manager')}
        {stat('Waiting for finance', 'pending_finance')}
        {stat('Approved, to be paid', 'approved')}
        {stat('Paid', 'paid')}
      </Surface>
      <FilterBar>
        <Field label="Show">
          {(p) => (
            <Select
              {...p}
              className="w-48"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="finance">Waiting for finance</option>
              <option value="pending">All pending</option>
              <option value="approved">Approved, to be paid</option>
              <option value="paid">Paid</option>
              <option value="rejected">Not approved</option>
              <option value="all">All</option>
            </Select>
          )}
        </Field>
        <Field label="Payroll month">
          {(p) => (
            <Input
              {...p}
              type="month"
              className="w-44"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          )}
        </Field>
      </FilterBar>
      <Surface>
        {q.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : q.isError ? (
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.claims.length ? (
          <ClaimRows rows={q.data.claims} showManager />
        ) : (
          <EmptyState title="No claims match these filters" />
        )}
      </Surface>
    </>
  );
};
