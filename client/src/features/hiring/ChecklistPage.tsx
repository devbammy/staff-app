import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, ChevronLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, Textarea } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatDate, formatWorkDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import { useSession } from '@/features/auth/session';
import { HeldAssets } from '@/features/assets/AssetPages';
import {
  OWNER_LABEL,
  useChecklist,
  useHiringMutation,
  useMyChecklists,
  type Checklist,
  type ChecklistItem,
  type ItemOwner,
} from './hooks';

const REASON: Record<string, string> = {
  resignation: 'Resignation',
  termination: 'Termination',
  contract_end: 'End of contract',
  retirement: 'Retirement',
  other: 'Other',
};
const ORDER: ItemOwner[] = ['employee', 'manager', 'buddy', 'hr', 'it', 'finance'];

const today = () => new Date(new Date().toISOString().slice(0, 10));

const ItemRow = ({ list, item }: { list: Checklist; item: ChecklistItem }) => {
  const tick = useHiringMutation((done: boolean) =>
    api.patch(`/recruitment/checklists/${list._id}/items/${item._id}`, { done }),
  );
  const overdue = !item.done && item.dueDate && new Date(item.dueDate) < today();
  const live = list.status === 'open';
  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.title}
        disabled={!item.canTick || !live || tick.isPending}
        onClick={() => tick.mutate(!item.done)}
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border transition-colors disabled:cursor-not-allowed',
          item.done ? 'border-ontime bg-ontime text-white' : 'border-line bg-surface',
          item.canTick && live && !item.done && 'hover:border-adire',
          !item.canTick && !item.done && 'opacity-50',
        )}
      >
        {item.done ? <Check className="size-3.5" aria-hidden /> : null}
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('text-sm', item.done && 'text-muted line-through')}>
          {item.title}
        </span>
        {item.description ? (
          <span className="text-xs text-muted">{item.description}</span>
        ) : null}
        <span className="text-xs text-muted">
          {item.done
            ? `Done ${formatDate(item.doneAt)}${item.doneBy?.name ? ` by ${item.doneBy.name}` : ''}`
            : item.dueDate
              ? `Due ${formatWorkDate(item.dueDate)}`
              : ''}
        </span>
      </div>
      {overdue ? <Badge tone="absent">Overdue</Badge> : null}
    </li>
  );
};

const ExitInterview = ({ list }: { list: Checklist }) => {
  const e = list.exitInterview;
  const [reasons, setReasons] = useState((e?.reasons ?? []).join(', '));
  const [comments, setComments] = useState(e?.comments ?? '');
  const [recommend, setRecommend] = useState<boolean | undefined>(e?.wouldRecommend);
  const [back, setBack] = useState<boolean | undefined>(e?.wouldReturn);
  const save = useHiringMutation(
    () =>
      api.post(`/recruitment/checklists/${list._id}/exit-interview`, {
        reasons: reasons
          .split(',')
          .map((r) => r.trim())
          .filter(Boolean),
        comments: comments || null,
        wouldRecommend: recommend,
        wouldReturn: back,
      }),
    'Exit interview saved',
  );
  const yesNo = (
    label: string,
    value: boolean | undefined,
    set: (v: boolean) => void,
  ) => (
    <fieldset className="flex flex-wrap items-center gap-3 text-sm">
      <legend className="sr-only">{label}</legend>
      <span className="w-56">{label}</span>
      {[true, false].map((v) => (
        <label key={String(v)} className="flex items-center gap-1.5">
          <input
            type="radio"
            name={label}
            checked={value === v}
            onChange={() => set(v)}
          />
          {v ? 'Yes' : 'No'}
        </label>
      ))}
    </fieldset>
  );
  return (
    <Surface>
      <SurfaceHeader title="Exit interview" />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p className="text-sm text-muted">
          Only HR sees this. It isn’t copied into the audit log.
        </p>
        <Field
          label="Main reasons for leaving"
          hint="Separate with commas, e.g. pay, growth, commute"
        >
          {(p) => (
            <Textarea
              {...p}
              rows={1}
              value={reasons}
              onChange={(ev) => setReasons(ev.target.value)}
            />
          )}
        </Field>
        <Field label="What they said">
          {(p) => (
            <Textarea
              {...p}
              rows={4}
              value={comments}
              onChange={(ev) => setComments(ev.target.value)}
            />
          )}
        </Field>
        {yesNo('Would recommend us as an employer', recommend, setRecommend)}
        {yesNo('Would come back', back, setBack)}
        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          >
            Save exit interview
          </Button>
          {e?.at ? (
            <span className="text-xs text-muted">
              Last saved {formatDate(e.at)}
              {e.by?.name ? ` by ${e.by.name}` : ''}
            </span>
          ) : null}
        </div>
      </div>
    </Surface>
  );
};

export const ChecklistPage = () => {
  const { id = '' } = useParams();
  const q = useChecklist(id);
  const session = useSession().data;
  const [cancelling, setCancelling] = useState(false);
  const cancel = useHiringMutation(
    () => api.post(`/recruitment/checklists/${id}/cancel`, {}),
    'Checklist cancelled',
    () => setCancelling(false),
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { checklist: list, canManage } = q.data;
  const mine = list.staff._id === session?.user._id;
  const onboarding = list.kind === 'onboarding';
  const done = list.items.filter((i) => i.done).length;
  const groups = ORDER.map((o) => ({
    owner: o,
    items: list.items.filter((i) => i.owner === o),
  })).filter((g) => g.items.length);

  return (
    <>
      <PageHeader
        back={
          <Link
            to={
              canManage
                ? `/hiring?tab=${onboarding ? 'onboarding' : 'offboarding'}`
                : mine
                  ? '/staff'
                  : '/hiring'
            }
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Back
          </Link>
        }
        title={
          mine
            ? onboarding
              ? 'Your first weeks'
              : 'Before you leave'
            : `${onboarding ? 'Joining' : 'Leaving'}: ${list.staff.name}`
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                list.status === 'complete'
                  ? 'ontime'
                  : list.status === 'cancelled'
                    ? 'neutral'
                    : 'adire'
              }
            >
              {list.status === 'complete'
                ? 'Complete'
                : list.status === 'cancelled'
                  ? 'Cancelled'
                  : `${done} of ${list.items.length} done`}
            </Badge>
            {onboarding ? 'First day' : 'Last day'} {formatWorkDate(list.date)}
            {list.reason ? ` · ${REASON[list.reason] ?? list.reason}` : ''}
            {list.manager ? ` · Manager: ${list.manager.name}` : ''}
            {list.buddy ? ` · Buddy: ${list.buddy.name}` : ''}
          </span>
        }
        actions={
          canManage && list.status === 'open' ? (
            <>
              {!onboarding ? (
                <Button asChild>
                  <Link to={`/admin/staff/${list.staff._id}`}>Record the exit</Link>
                </Button>
              ) : null}
              <Button variant="danger" onClick={() => setCancelling(true)}>
                Cancel checklist
              </Button>
            </>
          ) : null
        }
      />
      <div className="flex flex-col gap-6">
        <div
          role="progressbar"
          aria-label="Checklist progress"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={list.items.length}
          className="h-2 overflow-hidden rounded-full bg-ink/10"
        >
          <div
            className="h-full rounded-full bg-ontime"
            style={{ width: `${(done / Math.max(1, list.items.length)) * 100}%` }}
          />
        </div>
        {groups.map((g) => (
          <Surface key={g.owner}>
            <SurfaceHeader
              title={
                g.owner === 'employee'
                  ? mine
                    ? 'For you'
                    : 'For the new starter'
                  : OWNER_LABEL[g.owner]
              }
            />
            <ul className="divide-y divide-line">
              {g.items.map((i) => (
                <ItemRow key={i._id} list={list} item={i} />
              ))}
            </ul>
          </Surface>
        ))}
        {!onboarding && canManage ? (
          <HeldAssets
            staffId={list.staff._id}
            title="Still to hand back"
            emptyText="Nothing: all company equipment is back."
          />
        ) : null}
        {canManage && !onboarding ? <ExitInterview list={list} /> : null}
      </div>
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this checklist?"
        description="Use this if plans changed (for example, they stayed). It stays on record."
        confirmLabel="Cancel checklist"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(undefined)}
      />
    </>
  );
};

/**
 * On Today: a new starter's own checklist, and checklists where you're
 * the manager or buddy with items waiting for you.
 */
export const ChecklistCard = () => {
  const q = useMyChecklists();
  const me = useSession().data?.user._id;
  if (!q.data?.length) return null;
  const rows = q.data
    .map((c) => ({
      c,
      mineToDo: c.items.filter((i) => i.canTick && !i.done && i.owner !== 'hr').length,
      own: c.staff._id === me,
    }))
    .filter((r) => r.own || r.mineToDo);
  if (!rows.length) return null;
  return (
    <Surface aria-labelledby="checklists">
      <SurfaceHeader id="checklists" title="Joining and leaving" />
      <ul className="divide-y divide-line">
        {rows.map(({ c, mineToDo, own }) => (
          <li
            key={c._id}
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
          >
            <span className="text-sm">
              {own
                ? c.kind === 'onboarding'
                  ? 'Your first weeks'
                  : 'Before you leave'
                : `${c.kind === 'onboarding' ? 'Welcoming' : 'Saying goodbye to'} ${c.staff.name}`}
              <span className="text-muted">
                {' '}
                ·{' '}
                {mineToDo
                  ? `${mineToDo} for you`
                  : `${c.items.filter((i) => i.done).length} of ${c.items.length} done`}
              </span>
            </span>
            <Button asChild size="sm">
              <Link to={`/checklists/${c._id}`}>Open</Link>
            </Button>
          </li>
        ))}
      </ul>
    </Surface>
  );
};
