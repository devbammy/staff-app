import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronLeft, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatWhen } from '@/lib/format';
import {
  STATUS_LABEL,
  useCommsMutation,
  useMyTickets,
  useTicket,
  type HelpTicket,
  type TicketStatus,
} from '@/features/comms/hooks';
import { Conversation } from './Conversation';
import { CATEGORY_LABEL, CATEGORY_OPTIONS } from './categories';

const STATUS_TONE: Record<TicketStatus, Tone> = {
  open: 'adire',
  in_progress: 'adire',
  waiting: 'late',
  resolved: 'ontime',
  closed: 'neutral',
};
export const TicketStatusBadge = ({
  status,
  viewer,
}: {
  status: TicketStatus;
  viewer: 'staff' | 'admin';
}) => (
  <Badge tone={STATUS_TONE[status]}>
    {viewer === 'staff' && status === 'waiting'
      ? 'Waiting for your reply'
      : STATUS_LABEL[status]}
  </Badge>
);

const schema = z.object({
  title: z.string().trim().min(3, 'Give it a short title').max(200),
  category: z.string().min(1, 'Choose a category'),
  priority: z.enum(['normal', 'high', 'low']),
  message: z.string().trim().min(5, 'Describe what you need').max(5000),
});

const NewTicket = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const navigate = useNavigate();
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { category: '', priority: 'normal' },
  });
  const create = useCommsMutation(
    (v: z.infer<typeof schema>) => api.post<{ ticket: HelpTicket }>('/tickets', v),
    'Ticket sent to the help desk',
    ({ ticket }) => {
      form.reset({ category: '', priority: 'normal' });
      onOpenChange(false);
      navigate(`/staff/tickets/${ticket._id}`);
    },
  );
  const { errors } = form.formState;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New ticket"
        description="Ask HR for help, report a problem, or share an idea."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="ticket-form"
            loading={create.isPending}
          >
            Send ticket
          </Button>
        }
      >
        <form
          id="ticket-form"
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit((v) => create.mutate(v))}
          noValidate
        >
          <Field label="Title" error={errors.title?.message}>
            {(p) => <Input {...p} {...form.register('title')} />}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category" error={errors.category?.message}>
              {(p) => (
                <Select {...p} {...form.register('category')}>
                  <option value="" disabled>
                    Choose
                  </option>
                  {CATEGORY_OPTIONS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="How urgent">
              {(p) => (
                <Select {...p} {...form.register('priority')}>
                  <option value="low">Whenever you can</option>
                  <option value="normal">Normal</option>
                  <option value="high">It’s stopping my work</option>
                </Select>
              )}
            </Field>
          </div>
          <Field label="Message" error={errors.message?.message}>
            {(p) => <Textarea {...p} rows={5} {...form.register('message')} />}
          </Field>
          <p className="text-sm text-muted">
            For anonymous feedback, use{' '}
            <Link to="/staff/feedback" className="text-adire hover:underline">
              Speak up
            </Link>{' '}
            instead.
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const StaffHelpDeskPage = () => {
  const tickets = useMyTickets();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Help desk"
        description="Questions and problems for HR and IT. Replies show up here and in your notifications."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            New ticket
          </Button>
        }
      />
      <Surface>
        {tickets.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : tickets.isError ? (
          <ErrorNote error={tickets.error} onRetry={() => tickets.refetch()} />
        ) : !tickets.data.length ? (
          <EmptyState
            title="No tickets yet"
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                New ticket
              </Button>
            }
          >
            Need help? Open a ticket and the help desk will reply here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {tickets.data.map((t) => {
              const last = t.messages.at(-1);
              return (
                <li key={t._id}>
                  <Link
                    to={`/staff/tickets/${t._id}`}
                    className="flex items-center gap-4 px-5 py-4 hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-[560]">{t.title}</span>
                      <span className="text-sm text-muted">
                        {CATEGORY_LABEL[t.category] ?? 'Other'},{' '}
                        {last?.senderRole === 'admin' ? 'help desk replied' : 'updated'}{' '}
                        {formatWhen(last?.createdAt ?? t.createdAt)}
                      </span>
                    </span>
                    <TicketStatusBadge status={t.status} viewer="staff" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Surface>
      <NewTicket open={open} onOpenChange={setOpen} />
    </>
  );
};

export const StaffTicketPage = () => {
  const { id = '' } = useParams();
  const q = useTicket(id);
  const [confirm, setConfirm] = useState(false);
  const reply = useCommsMutation((message: string) =>
    api.post(`/tickets/${id}/messages`, { message }),
  );
  const close = useCommsMutation(
    () => api.post(`/tickets/${id}/close`),
    'Ticket closed',
    () => setConfirm(false),
  );

  const back = (
    <Link
      to="/staff/tickets"
      className="mb-1 inline-flex items-center gap-1 text-sm text-adire hover:underline"
    >
      <ChevronLeft className="size-4" aria-hidden />
      All tickets
    </Link>
  );

  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) {
    return (
      <>
        <PageHeader title="Ticket not found" back={back} />
        <p className="text-muted">It may have been removed, or the link is wrong.</p>
      </>
    );
  }
  const ticket = q.data.ticket;
  const answered = Boolean(ticket.firstResponseAt);
  return (
    <>
      <PageHeader
        title={ticket.title}
        back={back}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <TicketStatusBadge status={ticket.status} viewer="staff" />
            {CATEGORY_LABEL[ticket.category] ?? 'Other'}, opened{' '}
            {formatWhen(ticket.createdAt)}
            {!answered &&
            ticket.responseDueAt &&
            ['open', 'in_progress'].includes(ticket.status)
              ? ` · Expect a reply by ${formatWhen(ticket.responseDueAt)}`
              : ''}
          </span>
        }
        actions={
          ticket.status !== 'closed' ? (
            <Button onClick={() => setConfirm(true)}>Close ticket</Button>
          ) : null
        }
      />
      {ticket.status === 'resolved' ? (
        <p className="mb-4 rounded-control bg-ontime-soft px-4 py-3 text-sm">
          The help desk marked this as resolved. Reply if it isn’t sorted and it will
          reopen.
        </p>
      ) : null}
      <Surface className="p-5">
        <Conversation
          ticket={ticket}
          viewer="staff"
          replying={reply.isPending}
          onReply={(m, done) => reply.mutate(m, { onSuccess: done })}
        />
      </Surface>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Close this ticket?"
        description="Close it when your issue is sorted. You won’t be able to reply after closing."
        confirmLabel="Close ticket"
        loading={close.isPending}
        onConfirm={() => close.mutate(undefined)}
      />
    </>
  );
};
