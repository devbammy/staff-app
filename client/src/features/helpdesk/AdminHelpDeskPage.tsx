import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlarmClock } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { FilterBar, PageHeader, Pagination } from '@/components/ui/page';
import { cn } from '@/lib/cn';
import { formatWhen } from '@/lib/format';
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  useAgents,
  useCommsMutation,
  useTicket,
  useTicketQueue,
  type HelpTicket,
  type Priority,
  type TicketStatus,
} from '@/features/comms/hooks';
import { useSession } from '@/features/auth/session';
import { Conversation } from './Conversation';
import { CATEGORY_LABEL, CATEGORY_OPTIONS } from './categories';
import { TicketStatusBadge } from './StaffHelpDeskPage';

const nameOf = (v: unknown) =>
  typeof v === 'object' && v && 'name' in v ? String((v as { name: string }).name) : '';
const idOf = (v: unknown) =>
  typeof v === 'object' && v && '_id' in v
    ? String((v as { _id: string })._id)
    : String(v ?? '');

/** Deadline text for an open ticket */
const Due = ({ t }: { t: HelpTicket }) => {
  if (!['open', 'in_progress', 'waiting'].includes(t.status) || !t.resolveDueAt)
    return null;
  if (t.resolveBreached) {
    return (
      <Badge tone="absent">
        <AlarmClock className="size-3" aria-hidden /> Overdue
      </Badge>
    );
  }
  if (!t.firstResponseAt && t.responseBreached)
    return <Badge tone="late">Reply overdue</Badge>;
  return <span className="text-xs text-muted">Due {formatWhen(t.resolveDueAt)}</span>;
};

const PRIORITY_TONE: Record<Priority, 'neutral' | 'adire' | 'late' | 'absent'> = {
  low: 'neutral',
  normal: 'neutral',
  high: 'late',
  urgent: 'absent',
};

const TicketPanel = ({ id }: { id: string }) => {
  const q = useTicket(id);
  const agents = useAgents();
  const update = useCommsMutation(
    (body: object) => api.patch(`/tickets/${id}`, body),
    'Updated',
  );
  const reply = useCommsMutation((v: { message: string; internal: boolean }) =>
    api.post(`/tickets/${id}/messages`, v),
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const t = q.data.ticket;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-[560]">{t.title}</h2>
        <p className="text-sm text-muted">
          {nameOf(t.createdBy)} · opened {formatWhen(t.createdAt)}
          {t.firstResponseAt ? ` · first reply ${formatWhen(t.firstResponseAt)}` : ''}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Status">
          {(p) => (
            <Select
              {...p}
              value={t.status}
              onChange={(e) => update.mutate({ status: e.target.value as TicketStatus })}
            >
              {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Assigned to">
          {(p) => (
            <Select
              {...p}
              value={idOf(t.assignee)}
              onChange={(e) => update.mutate({ assignee: e.target.value || null })}
            >
              <option value="">No one yet</option>
              {agents.data?.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Priority" hint="Deadlines follow the priority.">
          {(p) => (
            <Select
              {...p}
              value={t.priority}
              onChange={(e) => update.mutate({ priority: e.target.value as Priority })}
            >
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map((x) => (
                <option key={x} value={x}>
                  {PRIORITY_LABEL[x]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Category">
          {(p) => (
            <Select
              {...p}
              value={t.category}
              onChange={(e) => update.mutate({ category: e.target.value })}
            >
              {CATEGORY_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
              {!CATEGORY_OPTIONS.some(([v]) => v === t.category) ? (
                <option value={t.category} disabled>
                  {CATEGORY_LABEL[t.category] ?? t.category}
                </option>
              ) : null}
            </Select>
          )}
        </Field>
      </div>
      {t.resolveDueAt ? (
        <p className={cn('text-sm', t.resolveBreached ? 'text-absent' : 'text-muted')}>
          Reply due {formatWhen(t.responseDueAt)}
          {t.responseBreached ? ' (missed)' : ''} · Resolve by{' '}
          {formatWhen(t.resolveDueAt)}
          {t.resolveBreached ? ' (missed)' : ''}
        </p>
      ) : null}
      <Conversation
        ticket={t}
        viewer="admin"
        staffName={nameOf(t.createdBy)}
        replying={reply.isPending}
        onReply={(message, done, internal) =>
          reply.mutate({ message, internal }, { onSuccess: done })
        }
      />
    </div>
  );
};

export const HelpDeskAdminPage = () => {
  const [params, setParams] = useSearchParams();
  const me = useSession().data?.user._id;
  const openId = params.get('open');
  const [f, setF] = useState({
    status: 'open',
    assignee: '',
    category: '',
    overdue: false,
    page: 1,
  });
  const q = useTicketQueue(f);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, page: 1, ...patch }));
  const select = (id: string | null) =>
    setParams(id ? { open: id } : {}, { replace: true });
  const s = q.data?.summary;

  return (
    <>
      <PageHeader
        title="Help desk"
        description="Tickets from staff, with reply and resolution deadlines."
      />
      {s ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {[
            [
              'All open',
              s.open,
              () => set({ assignee: '', overdue: false, status: 'open' }),
            ],
            [
              'Mine',
              s.mine,
              () => set({ assignee: 'me', overdue: false, status: 'open' }),
            ],
            [
              'Unassigned',
              s.unassigned,
              () => set({ assignee: 'none', overdue: false, status: 'open' }),
            ],
            [
              'Overdue',
              s.overdue,
              () => set({ overdue: true, assignee: '', status: 'open' }),
            ],
          ].map(([label, n, go]) => (
            <Button key={label as string} size="sm" onClick={go as () => void}>
              {label as string} <span className="tabular text-muted">{n as number}</span>
            </Button>
          ))}
        </div>
      ) : null}
      <FilterBar>
        <Field label="Status">
          {(p) => (
            <Select
              {...p}
              className="w-40"
              value={f.status}
              onChange={(e) => set({ status: e.target.value })}
            >
              <option value="open">Not finished</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
              <option value="all">All</option>
            </Select>
          )}
        </Field>
        <Field label="Assigned">
          {(p) => (
            <Select
              {...p}
              className="w-36"
              value={f.assignee}
              onChange={(e) => set({ assignee: e.target.value })}
            >
              <option value="">Anyone</option>
              <option value="me">Me</option>
              <option value="none">No one</option>
            </Select>
          )}
        </Field>
        <Field label="Category">
          {(p) => (
            <Select
              {...p}
              className="w-44"
              value={f.category}
              onChange={(e) => set({ category: e.target.value })}
            >
              <option value="">All</option>
              {CATEGORY_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <label className="flex h-10 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.overdue}
            onChange={(e) => set({ overdue: e.target.checked })}
          />
          Overdue only
        </label>
      </FilterBar>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Surface className="h-fit">
          {q.isPending ? (
            <div className="p-5">
              <Skeleton className="h-12 w-full" />
            </div>
          ) : q.isError ? (
            <ErrorNote error={q.error} onRetry={() => q.refetch()} />
          ) : q.data.tickets.length ? (
            <>
              <ul className="divide-y divide-line">
                {q.data.tickets.map((t) => (
                  <li key={t._id}>
                    <button
                      type="button"
                      aria-current={openId === t._id ? 'true' : undefined}
                      onClick={() => select(t._id)}
                      className={cn(
                        'flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-surface-2',
                        openId === t._id && 'bg-adire-soft/50',
                      )}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0 truncate font-[560]">{t.title}</span>
                        {t.priority === 'high' || t.priority === 'urgent' ? (
                          <Badge tone={PRIORITY_TONE[t.priority]}>
                            {PRIORITY_LABEL[t.priority]}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted">
                        {nameOf(t.createdBy)} · {CATEGORY_LABEL[t.category] ?? 'Other'}
                        {t.assignee
                          ? ` · ${idOf(t.assignee) === me ? 'You' : nameOf(t.assignee)}`
                          : ' · Unassigned'}
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <TicketStatusBadge status={t.status} viewer="admin" />
                        <Due t={t} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {q.data.meta && q.data.meta.pages > 1 ? (
                <Pagination
                  meta={q.data.meta}
                  onPage={(page) => setF((x) => ({ ...x, page }))}
                />
              ) : null}
            </>
          ) : (
            <EmptyState title="Nothing here">No tickets match these filters.</EmptyState>
          )}
        </Surface>
        <Surface className="p-5">
          {openId ? (
            <TicketPanel id={openId} />
          ) : (
            <p className="text-sm text-muted">Choose a ticket to read and reply.</p>
          )}
        </Surface>
      </div>
    </>
  );
};
