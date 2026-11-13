import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, Pin, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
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
import { PageHeader } from '@/components/ui/page';
import { formatDate, formatWhen, plural } from '@/lib/format';
import { can, useSession } from '@/features/auth/session';
import { usePeopleAndDepartments } from '@/features/hiring/hooks';
import {
  useAnnouncement,
  useAnnouncementFeed,
  useCommsMutation,
  useManagedAnnouncements,
  type ManagedAnnouncement,
} from './hooks';

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

// ======================= my feed =======================

export const AnnouncementsPage = () => {
  const q = useAnnouncementFeed();
  return (
    <>
      <PageHeader title="Announcements" description="News from HR and your team lead." />
      {q.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length ? (
        <Surface>
          <ul className="divide-y divide-line">
            {q.data.map((a) => (
              <li key={a._id}>
                <Link
                  to={`/announcements/${a._id}`}
                  className="flex flex-col gap-1 px-5 py-4 hover:bg-surface-2"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    {a.pinned ? (
                      <Pin className="size-3.5 text-adire" aria-label="Pinned" />
                    ) : null}
                    <span className={a.readAt ? '' : 'font-[560]'}>{a.title}</span>
                    {!a.readAt ? <Badge tone="adire">New</Badge> : null}
                    {a.requiresAck && !a.acknowledgedAt ? (
                      <Badge tone="late">Please confirm</Badge>
                    ) : null}
                  </span>
                  <span className="line-clamp-2 text-sm text-muted">{a.body}</span>
                  <span className="text-xs text-muted">
                    {a.sender?.name ?? 'HR'}
                    {a.senderKind === 'team' ? ' (your team)' : ''} ·{' '}
                    {formatWhen(a.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>
      ) : (
        <Surface>
          <EmptyState title="No announcements">
            News from HR and your team lead shows up here.
          </EmptyState>
        </Surface>
      )}
    </>
  );
};

// ======================= one announcement =======================

export const AnnouncementPage = () => {
  const { id = '' } = useParams();
  const q = useAnnouncement(id);
  const session = useSession().data;
  const ack = useCommsMutation(
    () => api.post(`/announcements/${id}/acknowledge`),
    'Thanks for confirming',
  );
  const remind = useCommsMutation(
    () => api.post<{ people: number }>(`/announcements/${id}/remind`),
    (_v, r) => `Reminder sent to ${plural(r.people, 'person', 'people')}`,
  );
  const [withdrawing, setWithdrawing] = useState(false);
  const withdraw = useCommsMutation(
    () => api.post(`/announcements/${id}/withdraw`),
    'Withdrawn',
    () => setWithdrawing(false),
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { announcement: a, stats, recipient } = q.data;
  const back = stats
    ? can(session, 'announcements:manage')
      ? '/admin/notification'
      : '/staff/team-notifications'
    : '/staff/announcements';
  return (
    <>
      <PageHeader
        back={
          <Link
            to={back}
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Announcements
          </Link>
        }
        title={a.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {a.status === 'withdrawn' ? <Badge>Withdrawn</Badge> : null}
            {a.sender?.name ?? 'HR'} · {formatWhen(a.createdAt)}
          </span>
        }
        actions={
          stats && a.status === 'published' ? (
            <>
              <Button variant="danger" onClick={() => setWithdrawing(true)}>
                Withdraw
              </Button>
              {stats.total > (a.requiresAck ? stats.acknowledged : stats.read) ? (
                <Button
                  loading={remind.isPending}
                  onClick={() => remind.mutate(undefined)}
                >
                  Remind the rest
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      <div className="flex flex-col gap-6">
        <Surface className="flex flex-col gap-4 p-5">
          <p className="max-w-prose whitespace-pre-line">{a.body}</p>
          {recipient && a.requiresAck ? (
            a.acknowledgedAt ? (
              <p className="text-sm text-muted">
                You confirmed this on {formatDate(a.acknowledgedAt)}.
              </p>
            ) : a.status === 'published' ? (
              <div>
                <Button
                  variant="primary"
                  loading={ack.isPending}
                  onClick={() => ack.mutate(undefined)}
                >
                  I’ve read this
                </Button>
              </div>
            ) : null
          ) : null}
        </Surface>
        {stats ? (
          <>
            <Surface className="p-5">
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div>
                  <dt className="text-sm text-muted">Sent to</dt>
                  <dd className="text-2xl font-bold tabular">{stats.total}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted">Read</dt>
                  <dd className="text-2xl font-bold tabular">
                    {stats.read}{' '}
                    <span className="text-base font-normal text-muted">
                      ({pct(stats.read, stats.total)}%)
                    </span>
                  </dd>
                </div>
                {a.requiresAck ? (
                  <div>
                    <dt className="text-sm text-muted">Confirmed</dt>
                    <dd className="text-2xl font-bold tabular">
                      {stats.acknowledged}{' '}
                      <span className="text-base font-normal text-muted">
                        ({pct(stats.acknowledged, stats.total)}%)
                      </span>
                    </dd>
                  </div>
                ) : null}
              </dl>
              {stats.departments.length > 1 ? (
                <ul className="mt-5 flex flex-col gap-2">
                  {stats.departments.map((d) => (
                    <li
                      key={d.name}
                      className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3 text-sm"
                    >
                      <span className="truncate">{d.name}</span>
                      <span
                        className="h-2 overflow-hidden rounded-full bg-ink/10"
                        aria-hidden
                      >
                        <span
                          className="block h-full bg-adire"
                          style={{ width: `${pct(d.read, d.total)}%` }}
                        />
                      </span>
                      <span className="text-right tabular text-muted">
                        {pct(d.read, d.total)}%
                        <span className="sr-only"> of {d.name} read it</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Surface>
            <Surface>
              <SurfaceHeader title="Who has seen it" />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-line text-left text-muted">
                      <th className="px-5 py-2 font-normal">Person</th>
                      <th className="px-3 py-2 font-normal">Read</th>
                      {a.requiresAck ? (
                        <th className="px-3 py-2 font-normal">Confirmed</th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {stats.people.map((p) => (
                      <tr key={p._id}>
                        <td className="px-5 py-2.5">
                          {p.name}
                          {p.department ? (
                            <span className="text-muted"> · {p.department}</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          {p.readAt ? (
                            formatWhen(p.readAt)
                          ) : (
                            <span className="text-muted">Not yet</span>
                          )}
                        </td>
                        {a.requiresAck ? (
                          <td className="px-3 py-2.5">
                            {p.ackAt ? (
                              formatWhen(p.ackAt)
                            ) : (
                              <span className="text-muted">Not yet</span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Surface>
          </>
        ) : null}
      </div>
      <ConfirmDialog
        open={withdrawing}
        onOpenChange={setWithdrawing}
        title="Withdraw this announcement?"
        description="It disappears from everyone’s feed. It stays on record with its read receipts."
        confirmLabel="Withdraw"
        danger
        loading={withdraw.isPending}
        onConfirm={() => withdraw.mutate(undefined)}
      />
    </>
  );
};

// ======================= manage (HR and team leads) =======================

const audienceText = (a: ManagedAnnouncement) =>
  a.audience === 'all'
    ? 'Everyone'
    : a.audience === 'departments'
      ? a.departments.map((d) => d.name).join(', ')
      : a.roles
          .map((r) => ({ staff: 'Staff', manager: 'Team leads', siwes: 'SIWES' })[r] ?? r)
          .join(', ');

export const ManageAnnouncementsPage = ({ team = false }: { team?: boolean }) => {
  const q = useManagedAnnouncements();
  const [composing, setComposing] = useState(false);
  return (
    <>
      <PageHeader
        title={team ? 'Team notices' : 'Announcements'}
        description={
          team
            ? 'Post to your team and see who has read it.'
            : 'Reach everyone, departments or job roles, and see who has read it.'
        }
        actions={
          <Button variant="primary" onClick={() => setComposing(true)}>
            <Plus />
            {team ? 'Post to your team' : 'New announcement'}
          </Button>
        }
      />
      {q.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length ? (
        <Surface>
          <ul className="divide-y divide-line">
            {q.data.map((a) => (
              <li
                key={a._id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <Link
                    to={`/announcements/${a._id}`}
                    className="font-[560] hover:underline"
                  >
                    {a.title}
                  </Link>
                  <span className="text-sm text-muted">
                    {audienceText(a)} · {formatDate(a.createdAt)}
                    {!team && a.sender?.name ? ` · ${a.sender.name}` : ''}
                  </span>
                </div>
                <span className="flex items-center gap-3 text-sm">
                  {a.status === 'withdrawn' ? <Badge>Withdrawn</Badge> : null}
                  {a.pinned ? <Badge tone="adire">Pinned</Badge> : null}
                  <span className="tabular text-muted">
                    {pct(a.requiresAck ? a.acknowledged : a.read, a.total)}%{' '}
                    {a.requiresAck ? 'confirmed' : 'read'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Surface>
      ) : (
        <Surface>
          <EmptyState title="Nothing posted yet" />
        </Surface>
      )}
      {composing ? (
        <ComposeDialog team={team} onClose={() => setComposing(false)} />
      ) : null}
    </>
  );
};

/** Team leads: post to their department and see who read it. */
export const TeamNoticesPage = () => <ManageAnnouncementsPage team />;

const ComposeDialog = ({ team, onClose }: { team: boolean; onClose: () => void }) => {
  const { departments } = usePeopleAndDepartments();
  const [f, setF] = useState({
    title: '',
    body: '',
    audience: 'all' as 'all' | 'departments' | 'roles',
    departments: [] as string[],
    roles: [] as string[],
    requiresAck: false,
    pinned: false,
    expiresAt: '',
  });
  const post = useCommsMutation(
    () =>
      api.post('/announcements', {
        ...f,
        audience: team ? 'all' : f.audience,
        expiresAt: f.expiresAt || null,
      }),
    'Posted. Everyone in the audience has been told.',
    onClose,
  );
  const toggle = (key: 'departments' | 'roles', v: string) =>
    setF((x) => ({
      ...x,
      [key]: x[key].includes(v) ? x[key].filter((y) => y !== v) : [...x[key], v],
    }));
  const ready =
    f.title.trim() &&
    f.body.trim() &&
    (team ||
      f.audience === 'all' ||
      (f.audience === 'departments' ? f.departments.length : f.roles.length));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={team ? 'Post to your team' : 'New announcement'}
        description="People get it in the app and by email, depending on their settings."
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!ready}
              loading={post.isPending}
              onClick={() => post.mutate(undefined)}
            >
              Post
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Title">
            {(p) => (
              <Input
                {...p}
                maxLength={160}
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            )}
          </Field>
          <Field label="Message">
            {(p) => (
              <Textarea
                {...p}
                rows={6}
                value={f.body}
                onChange={(e) => setF({ ...f, body: e.target.value })}
              />
            )}
          </Field>
          {!team ? (
            <>
              <Field label="Who gets it">
                {(p) => (
                  <Select
                    {...p}
                    value={f.audience}
                    onChange={(e) =>
                      setF({ ...f, audience: e.target.value as typeof f.audience })
                    }
                  >
                    <option value="all">Everyone</option>
                    <option value="departments">Chosen departments</option>
                    <option value="roles">Chosen job roles</option>
                  </Select>
                )}
              </Field>
              {f.audience === 'departments' ? (
                <fieldset className="flex flex-wrap gap-2">
                  <legend className="sr-only">Departments</legend>
                  {departments.map((d) => (
                    <label
                      key={d._id}
                      className="flex items-center gap-2 rounded-control border border-line px-3 py-1.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={f.departments.includes(d._id)}
                        onChange={() => toggle('departments', d._id)}
                      />
                      {d.name}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {f.audience === 'roles' ? (
                <fieldset className="flex flex-wrap gap-2">
                  <legend className="sr-only">Job roles</legend>
                  {[
                    ['staff', 'Staff'],
                    ['manager', 'Team leads'],
                    ['siwes', 'SIWES'],
                  ].map(([v, l]) => (
                    <label
                      key={v}
                      className="flex items-center gap-2 rounded-control border border-line px-3 py-1.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={f.roles.includes(v)}
                        onChange={() => toggle('roles', v)}
                      />
                      {l}
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </>
          ) : null}
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={f.requiresAck}
                onChange={(e) => setF({ ...f, requiresAck: e.target.checked })}
              />
              Ask people to confirm they’ve read it
            </label>
            {!team ? (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={f.pinned}
                  onChange={(e) => setF({ ...f, pinned: e.target.checked })}
                />
                Pin to the top of the feed
              </label>
            ) : null}
          </div>
          <Field label="Hide after (optional)">
            {(p) => (
              <Input
                {...p}
                type="date"
                className="w-48"
                value={f.expiresAt}
                onChange={(e) => setF({ ...f, expiresAt: e.target.value })}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};
