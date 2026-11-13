import { useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { formatWhen } from '@/lib/format';
import type { HelpTicket } from '@/features/comms/hooks';

/**
 * A ticket's messages as a conversation. `viewer` decides which side is
 * "you". Agents can add internal notes (requesters never receive them).
 * The reply box is hidden once the ticket is closed.
 */
export const Conversation = ({
  ticket,
  viewer,
  onReply,
  replying,
  staffName,
}: {
  ticket: Pick<HelpTicket, '_id' | 'messages' | 'status'>;
  viewer: 'staff' | 'admin';
  onReply: (message: string, done: () => void, internal: boolean) => void;
  replying?: boolean;
  staffName?: string;
}) => {
  const [message, setMessage] = useState('');
  const [internal, setInternal] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, and
  // React would call a returned value as the cleanup ("destroy is not a function")
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [ticket.messages.length]);

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-3" aria-label="Messages">
        {ticket.messages.map((m, i) => {
          const mine = m.senderRole === viewer;
          const who =
            m.senderRole === 'admin'
              ? viewer === 'staff'
                ? (m.author?.name ?? 'HR')
                : (m.author?.name ?? 'Help desk')
              : viewer === 'staff'
                ? 'You'
                : (staffName ?? m.author?.name ?? 'Staff');
          return (
            <li
              key={m._id ?? i}
              className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}
            >
              <div
                className={cn(
                  'max-w-[85%] whitespace-pre-line rounded-surface px-3.5 py-2.5',
                  m.internal
                    ? 'border border-dashed border-late/60 bg-late-soft text-ink'
                    : mine
                      ? 'bg-adire text-on-adire'
                      : 'bg-surface-2',
                )}
              >
                {m.internal ? (
                  <span className="mb-1 flex items-center gap-1 text-xs font-[560] text-late">
                    <Lock className="size-3" aria-hidden /> Internal note
                  </span>
                ) : null}
                {m.message}
              </div>
              <span className="text-xs text-muted">
                {mine && viewer === 'staff' ? 'You' : who}, {formatWhen(m.createdAt)}
              </span>
            </li>
          );
        })}
      </ol>
      <div ref={end} />
      {ticket.status === 'closed' ? (
        <p className="rounded-control bg-surface-2 px-3 py-2.5 text-sm text-muted">
          This ticket is closed. Start a new one if you need more help.
        </p>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (message.trim()) onReply(message.trim(), () => setMessage(''), internal);
          }}
        >
          <label htmlFor={`reply-${ticket._id}`} className="sr-only">
            {internal ? 'Internal note' : 'Reply'}
          </label>
          <Textarea
            id={`reply-${ticket._id}`}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              internal
                ? 'Only the help desk sees this'
                : viewer === 'admin'
                  ? 'Reply to the staff member'
                  : 'Write a reply to HR'
            }
            className={internal ? 'border-late/60 bg-late-soft/40' : undefined}
            rows={3}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {viewer === 'admin' ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={internal}
                  onChange={(e) => setInternal(e.target.checked)}
                />
                Internal note (not sent to them)
              </label>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!message.trim()} loading={replying}>
              {internal ? 'Add note' : 'Send reply'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};
