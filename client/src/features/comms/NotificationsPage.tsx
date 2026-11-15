import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader, Tab, Tabs, TabsContent, TabsList } from '@/components/ui/page';
import { cn } from '@/lib/cn';
import { formatWhen } from '@/lib/format';
import { useCommsMutation, useInbox, usePreferences, type Category } from './hooks';

/** All my notifications, and what I want to be told about and how [3.7]. */
export const NotificationsPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'all';
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Approvals, replies and news, and how you’d like to hear about them."
      />
      <Tabs
        value={tab}
        onValueChange={(v) => setParams(v === 'all' ? {} : { tab: v }, { replace: true })}
      >
        <TabsList>
          <Tab value="all">All</Tab>
          <Tab value="settings">Settings</Tab>
        </TabsList>
        <TabsContent value="all">
          <InboxList />
        </TabsContent>
        <TabsContent value="settings">
          <PreferencesForm />
        </TabsContent>
      </Tabs>
    </>
  );
};

const InboxList = () => {
  const q = useInbox();
  const markAll = useCommsMutation(
    () => api.post('/notifications/inbox/read', { all: true }),
    'All marked as read',
  );
  const markOne = useCommsMutation((id: string) =>
    api.post('/notifications/inbox/read', { ids: [id] }),
  );
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  return (
    <Surface>
      {q.data.unread ? (
        <div className="flex items-center justify-between border-b border-line px-5 py-3 text-sm">
          <span className="text-muted">{q.data.unread} unread</span>
          <Button size="sm" variant="ghost" onClick={() => markAll.mutate(undefined)}>
            Mark all read
          </Button>
        </div>
      ) : null}
      {q.data.items.length ? (
        <ul className="divide-y divide-line">
          {q.data.items.map((i) => {
            const content = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    i.readAt ? '' : 'bg-adire',
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className={cn('block', !i.readAt && 'font-[560]')}>
                    {i.title}
                  </span>
                  {i.body ? (
                    <span className="block text-sm text-muted">{i.body}</span>
                  ) : null}
                  <span className="text-xs text-muted">{formatWhen(i.createdAt)}</span>
                </span>
              </>
            );
            return (
              <li key={i._id}>
                {i.link ? (
                  <Link
                    to={i.link}
                    onClick={() => !i.readAt && markOne.mutate(i._id)}
                    className="flex items-start gap-3 px-5 py-3.5 hover:bg-surface-2"
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3 px-5 py-3.5">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="No notifications">
          Approvals, replies and news show up here.
        </EmptyState>
      )}
    </Surface>
  );
};

const Toggle = ({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cn(
      'relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50',
      checked ? 'bg-adire' : 'bg-ink/20',
    )}
  >
    <span
      aria-hidden
      className={cn(
        'absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform',
        checked ? 'translate-x-5' : 'translate-x-0',
      )}
    />
  </button>
);

const PreferencesForm = () => {
  const q = usePreferences();
  const save = useCommsMutation(
    (body: object) => api.put('/notifications/preferences', body),
    'Saved',
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  const set = (c: Category, ch: 'inApp' | 'email', v: boolean) =>
    save.mutate({ channels: { [c]: { [ch]: v } } });
  return (
    <div className="flex flex-col gap-6">
      <Surface>
        <table className="w-full text-sm">
          <caption className="sr-only">Notification settings by type</caption>
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="px-5 py-3 font-normal">About</th>
              <th className="w-24 px-3 py-3 text-center font-normal">In the app</th>
              <th className="w-24 px-3 py-3 text-center font-normal">By email</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(Object.keys(p.labels) as Category[]).map((c) => (
              <tr key={c}>
                <th scope="row" className="px-5 py-3 text-left font-normal">
                  {p.labels[c]}
                  {p.alwaysInApp.includes(c) ? (
                    <span className="block text-xs text-muted">
                      Always shown in the app so nothing waits on you.
                    </span>
                  ) : null}
                </th>
                <td className="px-3 py-3 text-center">
                  <Toggle
                    label={`${p.labels[c]} in the app`}
                    checked={p.channels[c].inApp}
                    disabled={p.alwaysInApp.includes(c) || save.isPending}
                    onChange={(v) => set(c, 'inApp', v)}
                  />
                </td>
                <td className="px-3 py-3 text-center">
                  <Toggle
                    label={`${p.labels[c]} by email`}
                    checked={p.channels[c].email}
                    disabled={save.isPending}
                    onChange={(v) => set(c, 'email', v)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Surface>
      <Surface className="flex items-center justify-between gap-4 p-5">
        <div className="flex flex-col gap-0.5">
          <span className="font-[560]">Show my birthday to colleagues</span>
          <span className="text-sm text-muted">
            Only the day and month, never the year.
          </span>
        </div>
        <Toggle
          label="Show my birthday to colleagues"
          checked={p.showBirthday}
          disabled={save.isPending}
          onChange={(v) => save.mutate({ showBirthday: v })}
        />
      </Surface>
      <p className="text-sm text-muted">
        Password and sign-in emails, payslips and invitations always come by email.
      </p>
    </div>
  );
};
