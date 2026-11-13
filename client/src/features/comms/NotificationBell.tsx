import { Link, useNavigate } from 'react-router-dom';
import * as Pop from '@radix-ui/react-popover';
import { Bell } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { formatWhen } from '@/lib/format';
import { useCommsMutation, useInbox, useUnreadCount, type InboxItem } from './hooks';

/**
 * The header bell [3.7]: unread count (refreshed every minute), the latest
 * items, and a link to everything plus notification settings.
 */
export const NotificationBell = () => {
  const unread = useUnreadCount();
  const count = unread.data ?? 0;
  return (
    <Pop.Root>
      <Pop.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
          className="relative"
        >
          <Bell />
          {count ? (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-absent px-1 text-[10px] font-[560] leading-4 text-white tabular"
            >
              {count > 99 ? '99+' : count}
            </span>
          ) : null}
        </Button>
      </Pop.Trigger>
      <Pop.Portal>
        <Pop.Content
          align="end"
          sideOffset={6}
          className="z-50 flex max-h-[min(32rem,80dvh)] w-[min(24rem,calc(100vw-1rem))] flex-col rounded-surface border border-line bg-surface shadow-float"
        >
          <BellPanel />
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
};

const BellPanel = () => {
  const inbox = useInbox();
  const navigate = useNavigate();
  const markAll = useCommsMutation(() =>
    api.post('/notifications/inbox/read', { all: true }),
  );
  const markOne = useCommsMutation((id: string) =>
    api.post('/notifications/inbox/read', { ids: [id] }),
  );
  const items = inbox.data?.items.slice(0, 12) ?? [];
  const open = (i: InboxItem) => {
    if (!i.readAt) markOne.mutate(i._id);
    if (i.link) navigate(i.link);
  };
  return (
    <>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-[560]">Notifications</h2>
        {inbox.data?.unread ? (
          <Button size="sm" variant="ghost" onClick={() => markAll.mutate(undefined)}>
            Mark all read
          </Button>
        ) : null}
      </div>
      <div className="flex-1 overflow-y-auto">
        {inbox.isPending ? (
          <p className="px-4 py-6 text-sm text-muted">Loading…</p>
        ) : items.length ? (
          <ul className="divide-y divide-line">
            {items.map((i) => (
              <li key={i._id}>
                <Pop.Close asChild>
                  <button
                    type="button"
                    onClick={() => open(i)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        i.readAt ? 'bg-transparent' : 'bg-adire',
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm', !i.readAt && 'font-[560]')}>
                        {i.title}
                        {!i.readAt ? <span className="sr-only"> (unread)</span> : null}
                      </span>
                      {i.body ? (
                        <span className="line-clamp-2 text-xs text-muted">{i.body}</span>
                      ) : null}
                      <span className="text-xs text-muted">
                        {formatWhen(i.createdAt)}
                      </span>
                    </span>
                  </button>
                </Pop.Close>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-8 text-sm text-muted">
            Nothing yet. Approvals, replies and news show up here.
          </p>
        )}
      </div>
      <div className="flex justify-between border-t border-line px-4 py-2.5 text-sm">
        <Pop.Close asChild>
          <Link to="/notifications" className="text-adire hover:underline">
            See all
          </Link>
        </Pop.Close>
        <Pop.Close asChild>
          <Link to="/notifications?tab=settings" className="text-muted hover:text-ink">
            Settings
          </Link>
        </Pop.Close>
      </div>
    </>
  );
};
