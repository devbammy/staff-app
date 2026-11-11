import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatWhen } from '@/lib/format';
import type { Ticket } from '@/lib/types';
import { Conversation } from './Conversation';
import { CATEGORY_LABEL } from './categories';

const useMyTickets = () =>
  useQuery({
    queryKey: ['tickets', 'mine'],
    queryFn: async () =>
      (await api.get<{ tickets: Ticket[] }>('/tickets/my-tickets')).tickets,
  });

const schema = z.object({
  title: z.string().trim().min(3, 'Give it a short title').max(200),
  category: z.string().min(1, 'Choose a category'),
  message: z.string().trim().min(5, 'Describe what you need').max(5000),
});

const NewTicket = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { category: '' },
  });
  const create = useMutation({
    mutationFn: (v: z.infer<typeof schema>) =>
      api.post<{ ticket: Ticket }>('/tickets/create', v),
    onSuccess: ({ ticket }) => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      toast.success('Ticket sent to HR');
      form.reset({ category: '' });
      onOpenChange(false);
      navigate(`/staff/tickets/${ticket._id}`);
    },
    onError: (e) => toast.error(e.message),
  });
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
          <Field label="Category" error={errors.category?.message}>
            {(p) => (
              <Select {...p} {...form.register('category')}>
                <option value="" disabled>
                  Choose
                </option>
                {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Message" error={errors.message?.message}>
            {(p) => <Textarea {...p} rows={5} {...form.register('message')} />}
          </Field>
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
        description="Questions and problems for HR. Replies show up here."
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
            Need help from HR? Open a ticket and they'll reply here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {tickets.data.map((t) => {
              const last = t.messages.at(-1);
              const awaitingYou = last?.senderRole === 'admin' && t.status === 'open';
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
                        {awaitingYou ? 'HR replied' : 'updated'}{' '}
                        {formatWhen(last?.createdAt ?? t.createdAt)}
                      </span>
                    </span>
                    <StatusBadge status={t.status} />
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
  const { id } = useParams();
  const qc = useQueryClient();
  const tickets = useMyTickets();
  const [confirm, setConfirm] = useState(false);
  const ticket = tickets.data?.find((t) => t._id === id);

  const reply = useMutation({
    mutationFn: (message: string) => api.put(`/tickets/reply/${id}`, { message }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
    onError: (e) => toast.error(e.message),
  });
  const close = useMutation({
    mutationFn: () => api.put(`/tickets/close/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      setConfirm(false);
      toast.success('Ticket closed');
    },
    onError: (e) => toast.error(e.message),
  });

  const back = (
    <Link
      to="/staff/tickets"
      className="mb-1 inline-flex items-center gap-1 text-sm text-adire hover:underline"
    >
      <ChevronLeft className="size-4" aria-hidden />
      All tickets
    </Link>
  );

  if (tickets.isPending) return <Skeleton className="h-40 w-full" />;
  if (tickets.isError)
    return <ErrorNote error={tickets.error} onRetry={() => tickets.refetch()} />;
  if (!ticket) {
    return (
      <>
        <PageHeader title="Ticket not found" back={back} />
        <p className="text-muted">It may have been removed, or the link is wrong.</p>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={ticket.title}
        back={back}
        description={
          <span className="flex items-center gap-2">
            <StatusBadge status={ticket.status} />
            {CATEGORY_LABEL[ticket.category] ?? 'Other'}, opened{' '}
            {formatWhen(ticket.createdAt)}
          </span>
        }
        actions={
          ticket.status !== 'closed' ? (
            <Button onClick={() => setConfirm(true)}>Close ticket</Button>
          ) : null
        }
      />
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
        description="Close it when your issue is sorted. You won't be able to reply after closing."
        confirmLabel="Close ticket"
        loading={close.isPending}
        onConfirm={() => close.mutate()}
      />
    </>
  );
};
