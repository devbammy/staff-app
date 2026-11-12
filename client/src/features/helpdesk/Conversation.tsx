import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/field';
import { cn } from '@/lib/cn';
import { formatWhen } from '@/lib/format';
import type { Ticket } from '@/lib/types';

/**
 * A ticket's messages as a conversation. `viewer` decides which side is
 * "you". The reply box is hidden once the ticket is closed.
 */
export const Conversation = ({
  ticket,
  viewer,
  onReply,
  replying,
  staffName,
}: {
  ticket: Ticket;
  viewer: 'staff' | 'admin';
  onReply: (message: string, done: () => void) => void;
  replying?: boolean;
  staffName?: string;
}) => {
  const [message, setMessage] = useState('');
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
              ? 'HR'
              : viewer === 'staff'
                ? 'You'
                : (staffName ?? 'Staff');
          return (
            <li
              key={i}
              className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}
            >
              <div
                className={cn(
                  'max-w-[85%] whitespace-pre-line rounded-surface px-3.5 py-2.5',
                  mine ? 'bg-adire text-on-adire' : 'bg-surface-2',
                )}
              >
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
            if (message.trim()) onReply(message.trim(), () => setMessage(''));
          }}
        >
          <label htmlFor={`reply-${ticket._id}`} className="sr-only">
            Reply
          </label>
          <Textarea
            id={`reply-${ticket._id}`}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              viewer === 'admin' ? 'Reply to the staff member' : 'Write a reply to HR'
            }
            rows={3}
          />
          <Button
            type="submit"
            className="self-end"
            disabled={!message.trim()}
            loading={replying}
          >
            Send reply
          </Button>
        </form>
      )}
    </div>
  );
};
