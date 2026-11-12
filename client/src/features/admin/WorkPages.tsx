import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ExternalLink, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Avatar, EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DataTable,
  FilterBar,
  PageHeader,
  Pagination,
  Tab,
  Tabs,
  TabsList,
} from '@/components/ui/page';
import { Rating } from '@/components/ui/rating';
import { TaskForm, type TaskValues } from '@/features/tasks/TaskForm';
import { Conversation } from '@/features/helpdesk/Conversation';
import { CATEGORY_LABEL } from '@/features/helpdesk/categories';
import { cn } from '@/lib/cn';
import {
  formatDate,
  formatWhen,
  formatWorkDate,
  lagosNow,
  periodLabel,
  plural,
} from '@/lib/format';
import type { PageMeta, Task, TaskStatus, Ticket } from '@/lib/types';
import type { Review } from '@/features/staff/ReviewsPage';
import { deptName, useDepartments, useStaffOptions } from './hooks';

const nameOf = (ref: unknown) =>
  typeof ref === 'object' && ref && 'name' in ref
    ? String((ref as { name: string }).name)
    : 'Unknown';

// ======================= Reviews =======================
const reviewSchema = z.object({
  staffId: z.string().min(1, 'Choose who you are reviewing'),
  period: z.string().regex(/^\d{4}-\d{2}$/, 'Choose the month this review covers'),
  rating: z.number().int().min(1, 'Choose a rating').max(5),
  comments: z.string().trim().max(5000).optional(),
});
type ReviewValues = z.infer<typeof reviewSchema>;

const RATING_HINT = [
  '',
  'Well below expectations',
  'Below expectations',
  'Meets expectations',
  'Above expectations',
  'Outstanding',
];

const AddReview = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const people = useStaffOptions(open);
  const form = useForm<ReviewValues>({
    resolver: zodResolver(reviewSchema),
    defaultValues: { period: lagosNow().monthKey, rating: 0, comments: '' },
  });
  const rating = form.watch('rating');
  const add = useMutation({
    mutationFn: (v: ReviewValues) => api.post('/review/add', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      toast.success('Review saved. The person can see it now.');
      form.reset({ period: lagosNow().monthKey, rating: 0, comments: '' });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Write a review"
        description="One review per person per month. The person sees it in their Reviews."
        footer={
          <Button
            variant="primary"
            type="submit"
            form="review-form"
            loading={add.isPending}
          >
            Save review
          </Button>
        }
      >
        <form
          id="review-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => add.mutate(v))}
        >
          <Field label="Person" error={errors.staffId?.message}>
            {(p) => (
              <Select {...p} defaultValue="" {...form.register('staffId')}>
                <option value="" disabled>
                  Choose a person
                </option>
                {people.data
                  ?.filter((s) => s.role !== 'admin')
                  .map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label="Month" error={errors.period?.message}>
            {(p) => (
              <Input
                {...p}
                type="month"
                max={lagosNow().monthKey}
                {...form.register('period')}
              />
            )}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-[560]">Rating</legend>
            <div className="flex gap-2" role="radiogroup">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n}: ${RATING_HINT[n]}`}
                  onClick={() => form.setValue('rating', n, { shouldValidate: true })}
                  className={cn(
                    'size-11 rounded-control border text-base font-[560] tabular',
                    rating >= n
                      ? 'border-adire bg-adire text-on-adire'
                      : 'border-line bg-surface hover:border-muted/60',
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className={cn('text-sm', errors.rating ? 'text-absent' : 'text-muted')}>
              {errors.rating?.message ??
                (rating ? RATING_HINT[rating] : 'From 1 (well below) to 5 (outstanding)')}
            </p>
          </fieldset>
          <Field label="Comments" hint="What went well, and what to work on.">
            {(p) => <Textarea {...p} rows={5} {...form.register('comments')} />}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** Monthly check-ins (quick 1–5 ratings). Embedded as a tab of Performance [3.5]. */
export const ReviewsAdminPage = ({ embedded = false }: { embedded?: boolean }) => {
  const people = useStaffOptions();
  const [staffId, setStaffId] = useState('');
  const [period, setPeriod] = useState('');
  const [open, setOpen] = useState(false);
  const reviews = useQuery({
    queryKey: ['admin', 'reviews', staffId, period],
    queryFn: async () =>
      (
        await api.get<{ reviews: Review[] }>('/review/all', {
          staffId: staffId || undefined,
          period: period || undefined,
        })
      ).reviews,
  });
  return (
    <>
      {embedded ? null : (
        <PageHeader
          title="Performance reviews"
          description="Monthly ratings and feedback for each person."
          actions={
            <Button variant="primary" onClick={() => setOpen(true)}>
              <Plus />
              Write a review
            </Button>
          }
        />
      )}
      <FilterBar>
        <Field label="Person">
          {(p) => (
            <Select
              {...p}
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="w-56"
            >
              <option value="">Everyone</option>
              {people.data?.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Month">
          {(p) => (
            <Input
              {...p}
              type="month"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="w-48"
            />
          )}
        </Field>
        {period || staffId ? (
          <Button variant="ghost" onClick={() => (setPeriod(''), setStaffId(''))}>
            Clear filters
          </Button>
        ) : null}
        {embedded ? (
          <Button className="ml-auto" onClick={() => setOpen(true)}>
            <Plus />
            Write a check-in
          </Button>
        ) : null}
      </FilterBar>
      <Surface>
        {reviews.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : reviews.isError ? (
          <ErrorNote error={reviews.error} onRetry={() => reviews.refetch()} />
        ) : !reviews.data.length ? (
          <EmptyState
            title="No reviews found"
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                Write a review
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {reviews.data.map((r) => (
              <li key={r._id} className="flex flex-col gap-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-3">
                    <Avatar name={nameOf(r.staff)} />
                    <span>
                      <span className="block font-[560]">{nameOf(r.staff)}</span>
                      <span className="text-sm text-muted">{periodLabel(r.period)}</span>
                    </span>
                  </span>
                  <Rating value={r.rating} />
                </div>
                {r.comments ? (
                  <p className="max-w-prose whitespace-pre-line text-sm">{r.comments}</p>
                ) : null}
                <p className="text-xs text-muted">
                  By {r.reviewer}, {formatDate(r.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Surface>
      <AddReview open={open} onOpenChange={setOpen} />
    </>
  );
};

// ======================= Tasks =======================
export const TasksAdminPage = () => {
  const qc = useQueryClient();
  const people = useStaffOptions();
  const depts = useDepartments();
  const [status, setStatus] = useState<'' | TaskStatus>('');
  const [department, setDepartment] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const today = lagosNow().dateKey;

  const list = useQuery({
    queryKey: ['admin', 'tasks', status, department, page],
    queryFn: () =>
      api.get<{ tasks: Task[]; meta: PageMeta }>('/tasks/all', {
        status: status || undefined,
        department: department || undefined,
        page,
        limit: 25,
      }),
    placeholderData: keepPreviousData,
  });
  const done = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
    setEditing(null);
    setCreating(false);
    setDeleting(null);
  };
  const save = useMutation({
    mutationFn: (v: TaskValues) =>
      editing ? api.put(`/tasks/${editing._id}`, v) : api.post('/tasks/assign', v),
    onSuccess: () => {
      toast.success(editing ? 'Task saved' : 'Task assigned');
      done();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/tasks/${id}`),
    onSuccess: () => {
      toast.success('Task deleted');
      done();
    },
    onError: (e) => toast.error(e.message),
  });
  const options = useMemo(
    () =>
      (people.data ?? [])
        .filter((s) => s.role !== 'admin')
        .map((s) => ({
          _id: s._id,
          name: s.name,
          hint: deptName(s.department) ?? 'no department',
        })),
    [people.data],
  );

  return (
    <>
      <PageHeader
        title="Tasks"
        description="Every task across the company. Team leads manage their own team's tasks too."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            Assign task
          </Button>
        }
      />
      <FilterBar>
        <Field label="Status">
          {(p) => (
            <Select
              {...p}
              value={status}
              onChange={(e) => (setStatus(e.target.value as TaskStatus), setPage(1))}
              className="w-44"
            >
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="in-progress">In progress</option>
              <option value="completed">Done</option>
            </Select>
          )}
        </Field>
        <Field label="Department">
          {(p) => (
            <Select
              {...p}
              value={department}
              onChange={(e) => (setDepartment(e.target.value), setPage(1))}
              className="w-48"
            >
              <option value="">All</option>
              {depts.data?.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </FilterBar>
      <Surface>
        {list.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <>
            <DataTable
              caption="Tasks"
              rows={list.data.tasks}
              rowKey={(t) => t._id}
              onRowClick={setEditing}
              empty={<EmptyState title="No tasks match these filters" />}
              columns={[
                {
                  key: 'title',
                  header: 'Task',
                  cell: (t) => (
                    <span>
                      <span className="block font-[560]">{t.title}</span>
                      <span className="text-sm text-muted">{nameOf(t.assignedTo)}</span>
                    </span>
                  ),
                },
                {
                  key: 'due',
                  header: 'Due',
                  secondary: true,
                  cell: (t) =>
                    t.dueDate ? (
                      <span
                        className={
                          t.status !== 'completed' && t.dueDate.slice(0, 10) < today
                            ? 'text-absent'
                            : ''
                        }
                      >
                        {formatWorkDate(t.dueDate)}
                      </span>
                    ) : (
                      <span className="text-muted">None</span>
                    ),
                },
                {
                  key: 'by',
                  header: 'From',
                  secondary: true,
                  cell: (t) => (t.assignedBy === 'Admin' ? 'HR / admin' : 'Team lead'),
                },
                {
                  key: 'status',
                  header: 'Status',
                  cell: (t) => <StatusBadge status={t.status} />,
                },
              ]}
            />
            <Pagination meta={list.data.meta} onPage={setPage} />
          </>
        )}
      </Surface>
      <TaskForm
        open={creating || Boolean(editing)}
        onOpenChange={(o) => !o && (setCreating(false), setEditing(null))}
        people={options}
        task={editing}
        saving={save.isPending}
        onSave={(v) => save.mutate(v)}
        onDelete={() => editing && setDeleting(editing)}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this task?"
        description="It disappears for the person it was assigned to. This can't be undone."
        confirmLabel="Delete task"
        danger
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting._id)}
      />
    </>
  );
};

// ======================= Help desk =======================
export const HelpDeskAdminPage = () => {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<'open' | 'resolved' | 'closed' | ''>('open');
  const [page, setPage] = useState(1);
  const focus = params.get('focus');
  const list = useQuery({
    queryKey: ['admin', 'tickets', status, page],
    queryFn: () =>
      api.get<{ tickets: Ticket[]; meta: PageMeta }>('/tickets/all', {
        status: status || undefined,
        page,
        limit: 25,
      }),
    placeholderData: keepPreviousData,
  });
  const [openId, setOpenId] = useState<string | null>(focus);
  useEffect(() => setOpenId(focus), [focus]);
  const ticket = list.data?.tickets.find((t) => t._id === openId);

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'tickets'] });
  const reply = useMutation({
    mutationFn: (message: string) =>
      api.put(`/tickets/admin/reply/${openId}`, { message }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const setTicketStatus = useMutation({
    mutationFn: (s: 'resolved' | 'closed' | 'open') =>
      api.put(`/tickets/admin/status/${openId}`, { status: s }),
    onSuccess: (_d, s) => {
      refresh();
      toast.success(s === 'open' ? 'Ticket reopened' : `Ticket ${s}`);
    },
    onError: (e) => toast.error(e.message),
  });
  const close = () => {
    setOpenId(null);
    if (focus) setParams({}, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Help desk"
        description="Questions, problems and ideas from staff."
      />
      <Tabs
        value={status || 'all'}
        onValueChange={(v) => (setStatus(v === 'all' ? '' : (v as 'open')), setPage(1))}
      >
        <TabsList>
          <Tab value="open">Open</Tab>
          <Tab value="resolved">Resolved</Tab>
          <Tab value="closed">Closed</Tab>
          <Tab value="all">All</Tab>
        </TabsList>
      </Tabs>
      <Surface>
        {list.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data.tickets.length ? (
          <EmptyState title={status === 'open' ? 'No open tickets' : 'Nothing here'} />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {list.data.tickets.map((t) => {
                const last = t.messages.at(-1);
                const waiting = t.status === 'open' && last?.senderRole === 'staff';
                return (
                  <li key={t._id}>
                    <button
                      type="button"
                      onClick={() => setOpenId(t._id)}
                      className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-surface-2"
                    >
                      <Avatar name={nameOf(t.createdBy)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-[560]">{t.title}</span>
                        <span className="text-sm text-muted">
                          {nameOf(t.createdBy)}, {CATEGORY_LABEL[t.category] ?? 'Other'},{' '}
                          {formatWhen(last?.createdAt ?? t.createdAt)}
                        </span>
                      </span>
                      {waiting ? (
                        <span className="text-sm font-[560] text-late">
                          Needs a reply
                        </span>
                      ) : null}
                      <StatusBadge status={t.status} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pagination meta={list.data.meta} onPage={setPage} />
          </>
        )}
      </Surface>
      {ticket ? (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent
            title={ticket.title}
            description={`${nameOf(ticket.createdBy)}, ${CATEGORY_LABEL[ticket.category] ?? 'Other'}`}
            footer={
              ticket.status === 'open' ? (
                <>
                  <Button
                    loading={
                      setTicketStatus.isPending && setTicketStatus.variables === 'closed'
                    }
                    onClick={() => setTicketStatus.mutate('closed')}
                  >
                    Close ticket
                  </Button>
                  <Button
                    variant="primary"
                    loading={
                      setTicketStatus.isPending &&
                      setTicketStatus.variables === 'resolved'
                    }
                    onClick={() => setTicketStatus.mutate('resolved')}
                  >
                    Mark resolved
                  </Button>
                </>
              ) : (
                <Button
                  onClick={() => setTicketStatus.mutate('open')}
                  loading={setTicketStatus.isPending}
                >
                  Reopen ticket
                </Button>
              )
            }
          >
            <Conversation
              ticket={ticket}
              viewer="admin"
              staffName={nameOf(ticket.createdBy)}
              replying={reply.isPending}
              onReply={(m, done) => reply.mutate(m, { onSuccess: done })}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
};

// ======================= Announcements =======================
interface AnnouncementReport {
  _id: string;
  title: string;
  message: string;
  sender: { role: string; name: string; department: string | null };
  totalRecipients: number;
  totalRead: number;
  readers: Array<{ _id: string; name: string; department: string | null }>;
  createdAt: string;
}

const announceSchema = z.object({
  title: z.string().trim().min(3, 'Add a short title').max(200),
  message: z.string().trim().min(3, 'Write the announcement').max(5000),
});

export const AnnouncementsAdminPage = () => {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [readers, setReaders] = useState<AnnouncementReport | null>(null);
  const [deleting, setDeleting] = useState<AnnouncementReport | null>(null);
  const list = useQuery({
    queryKey: ['admin', 'announcements'],
    queryFn: async () =>
      (await api.get<{ data: AnnouncementReport[] }>('/notifications/report')).data,
  });
  const form = useForm<z.infer<typeof announceSchema>>({
    resolver: zodResolver(announceSchema),
  });
  const send = useMutation({
    mutationFn: (v: z.infer<typeof announceSchema>) =>
      api.post('/notifications/send-notification', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      toast.success('Announcement sent to everyone');
      form.reset();
      setOpen(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/notifications/delete-notification/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      toast.success('Announcement deleted');
      setDeleting(null);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;

  return (
    <>
      <PageHeader
        title="Announcements"
        description="Company-wide notices, and team leads' notices to their teams, with who has read them."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            New announcement
          </Button>
        }
      />
      <Surface>
        {list.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : !list.data.length ? (
          <EmptyState title="No announcements yet" />
        ) : (
          <ul className="divide-y divide-line">
            {list.data.map((n) => {
              const pct = n.totalRecipients
                ? Math.round((n.totalRead / n.totalRecipients) * 100)
                : 0;
              return (
                <li
                  key={n._id}
                  className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-[560]">{n.title}</p>
                    <p className="line-clamp-2 text-sm">{n.message}</p>
                    <p className="mt-1 text-xs text-muted">
                      {n.sender.role === 'Manager'
                        ? `${n.sender.name} to ${n.sender.department ?? 'their team'}`
                        : 'Everyone'}
                      , {formatWhen(n.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 sm:w-64">
                    <div
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.07]"
                      aria-hidden
                    >
                      <div className="h-full bg-adire" style={{ width: `${pct}%` }} />
                    </div>
                    <button
                      type="button"
                      className="text-sm text-adire tabular hover:underline"
                      onClick={() => setReaders(n)}
                    >
                      {n.totalRead} of {n.totalRecipients} read
                    </button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(n)}>
                      Delete
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Surface>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="New announcement"
          description="Everyone at StarTech receives it in their announcements."
          footer={
            <Button
              variant="primary"
              type="submit"
              form="announce-form"
              loading={send.isPending}
            >
              Send to everyone
            </Button>
          }
        >
          <form
            id="announce-form"
            className="flex flex-col gap-4"
            noValidate
            onSubmit={form.handleSubmit((v) => send.mutate(v))}
          >
            <Field label="Title" error={errors.title?.message}>
              {(p) => <Input {...p} {...form.register('title')} />}
            </Field>
            <Field label="Message" error={errors.message?.message}>
              {(p) => <Textarea {...p} rows={6} {...form.register('message')} />}
            </Field>
          </form>
        </DialogContent>
      </Dialog>
      {readers ? (
        <Dialog open onOpenChange={(o) => !o && setReaders(null)}>
          <DialogContent
            title={`Read by ${readers.totalRead} of ${readers.totalRecipients}`}
            description={readers.title}
          >
            {readers.readers.length ? (
              <ul className="divide-y divide-line">
                {readers.readers.map((r) => (
                  <li key={r._id} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="font-[560]">{r.name}</span>
                    <span className="text-muted">{r.department ?? 'No department'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">No one has opened it yet.</p>
            )}
          </DialogContent>
        </Dialog>
      ) : null}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this announcement?"
        description="It disappears from everyone's announcements."
        confirmLabel="Delete announcement"
        danger
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting._id)}
      />
    </>
  );
};

// ======================= Reports =======================
interface AdminReport {
  _id: string;
  title: string;
  department: string;
  message: string;
  fileUrl: string;
  createdAt: string;
  createdBy?: { name: string; email?: string } | null;
}

export const ReportsAdminPage = () => {
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: async () =>
      (await api.get<{ reports: AdminReport[] }>('/reports/all')).reports,
  });
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list.data ?? []).filter(
      (r) =>
        !s ||
        [r.title, r.department, r.createdBy?.name].some((v) =>
          v?.toLowerCase().includes(s),
        ),
    );
  }, [list.data, q]);
  return (
    <>
      <PageHeader
        title="Reports"
        description="Reports submitted by staff, newest first."
      />
      <FilterBar>
        <Field label="Search" className="min-w-64 flex-1">
          {(p) => (
            <Input
              {...p}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Title, department or person"
            />
          )}
        </Field>
      </FilterBar>
      <Surface>
        {list.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Reports"
            rows={rows}
            rowKey={(r) => r._id}
            empty={<EmptyState title={q ? 'No reports match' : 'No reports yet'} />}
            columns={[
              {
                key: 'title',
                header: 'Report',
                cell: (r) => (
                  <span>
                    <span className="block font-[560]">{r.title}</span>
                    <span className="line-clamp-1 text-sm text-muted">{r.message}</span>
                  </span>
                ),
              },
              {
                key: 'by',
                header: 'From',
                cell: (r) => r.createdBy?.name ?? 'Removed',
                secondary: true,
              },
              {
                key: 'dept',
                header: 'Department',
                cell: (r) => r.department,
                secondary: true,
              },
              {
                key: 'when',
                header: 'Submitted',
                cell: (r) => formatDate(r.createdAt),
                secondary: true,
              },
              {
                key: 'file',
                header: 'File',
                cell: (r) => (
                  <a
                    href={r.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-adire hover:underline"
                  >
                    Open
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ),
              },
            ]}
          />
        )}
      </Surface>
      <p className="mt-3 text-sm text-muted">{plural(rows.length, 'report')}</p>
    </>
  );
};
