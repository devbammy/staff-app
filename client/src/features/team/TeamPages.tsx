import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  Avatar,
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { FilterBar, PageHeader } from '@/components/ui/page';
import { DayRibbon, type Arrival } from '@/features/attendance/DayRibbon';
import { useAttendancePolicy } from '@/features/attendance/hooks';
import { TaskForm, type TaskValues } from '@/features/tasks/TaskForm';
import { formatTime, formatWhen, formatWorkDate, lagosNow, plural } from '@/lib/format';
import type { AttendanceStatus, Task, TaskStatus } from '@/lib/types';

interface TeamMember {
  _id: string;
  name: string;
  email: string;
  status: AttendanceStatus | 'none';
  clockInTime: string | null;
  clockOutTime: string | null;
}

const useTeamAttendance = () =>
  useQuery({
    queryKey: ['team', 'attendance'],
    queryFn: () =>
      api.get<{ department: { name: string }; members: TeamMember[] }>(
        '/manager/team-attendance',
      ),
    refetchInterval: 60_000,
  });

const useTeamTasks = () =>
  useQuery({
    queryKey: ['team', 'tasks'],
    queryFn: async () => (await api.get<{ tasks: Task[] }>('/manager/all-tasks')).tasks,
  });

const useTeamMembers = () =>
  useQuery({
    queryKey: ['team', 'members'],
    queryFn: async () =>
      (
        await api.get<{ members: Array<{ _id: string; name: string }> }>(
          '/manager/my-team-members',
        )
      ).members,
  });

// ---------------- Team overview ----------------
export const TeamOverviewPage = () => {
  const team = useTeamAttendance();
  const tasks = useTeamTasks();
  const policy = useAttendancePolicy();
  const today = lagosNow().dateKey;

  const arrivals: Arrival[] = useMemo(
    () =>
      (team.data?.members ?? [])
        .filter((m) => m.clockInTime)
        .map((m) => ({
          at: m.clockInTime!,
          status: m.status === 'late' ? 'late' : 'present',
        })),
    [team.data],
  );
  const taskStats = useMemo(() => {
    const list = tasks.data ?? [];
    return {
      open: list.filter((t) => t.status !== 'completed').length,
      overdue: list.filter(
        (t) => t.status !== 'completed' && t.dueDate && t.dueDate.slice(0, 10) < today,
      ).length,
      done: list.filter((t) => t.status === 'completed').length,
    };
  }, [tasks.data, today]);

  if (team.isPending) return <Skeleton className="h-60 w-full" />;
  if (team.isError)
    return <ErrorNote error={team.error} onRetry={() => team.refetch()} />;
  const members = team.data.members;

  return (
    <>
      <PageHeader
        title={team.data.department.name}
        description={`Your team today: ${plural(members.length, 'person', 'people')}.`}
      />
      <div className="flex flex-col gap-8">
        {policy.data && !policy.data.isWeekend ? (
          <section aria-label="Arrivals today" className="flex flex-col gap-4">
            <p className="text-muted">
              <span className="text-2xl font-[500] text-ink tabular">
                {arrivals.length}
              </span>{' '}
              of {members.length} in,{' '}
              <span className="font-[560] text-late">
                {arrivals.filter((a) => a.status === 'late').length} late
              </span>
            </p>
            <DayRibbon window={policy.data.window} arrivals={arrivals} />
          </section>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Surface aria-labelledby="team-today">
            <SurfaceHeader id="team-today" title="Team today" />
            {!members.length ? (
              <EmptyState title="No one in your team yet">
                HR adds people to departments.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {members.map((m) => (
                  <li key={m._id} className="flex items-center gap-3 px-5 py-3">
                    <Avatar name={m.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-[560]">{m.name}</span>
                      <span className="text-sm text-muted tabular">
                        {m.clockInTime
                          ? `In at ${formatTime(m.clockInTime)}${m.clockOutTime ? `, out at ${formatTime(m.clockOutTime)}` : ''}`
                          : 'Not clocked in'}
                      </span>
                    </span>
                    {m.status === 'none' ? (
                      <StatusBadge status="pending" label="Not in" />
                    ) : (
                      <StatusBadge status={m.status} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Surface>

          <Surface aria-labelledby="team-work">
            <SurfaceHeader id="team-work" title="Team tasks" />
            <dl className="grid grid-cols-3 gap-4 p-5">
              {[
                ['Open', taskStats.open, ''],
                ['Overdue', taskStats.overdue, taskStats.overdue ? 'text-absent' : ''],
                ['Done', taskStats.done, ''],
              ].map(([label, value, cls]) => (
                <div key={label as string}>
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className={`text-2xl font-[500] tabular ${cls}`}>
                    {value as number}
                  </dd>
                </div>
              ))}
            </dl>
          </Surface>
        </div>
      </div>
    </>
  );
};

// ---------------- Team tasks ----------------
export const TeamTasksPage = () => {
  const qc = useQueryClient();
  const tasks = useTeamTasks();
  const members = useTeamMembers();
  const [status, setStatus] = useState<'' | TaskStatus>('');
  const [person, setPerson] = useState('');
  const [editing, setEditing] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);
  const today = lagosNow().dateKey;

  const save = useMutation({
    mutationFn: (v: TaskValues) =>
      editing
        ? api.put(`/manager/update-task/${editing._id}`, v)
        : api.post('/manager/assign-task', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team'] });
      toast.success(editing ? 'Task saved' : 'Task assigned');
      setEditing(null);
      setCreating(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const rows = useMemo(
    () =>
      (tasks.data ?? []).filter(
        (t) =>
          (!status || t.status === status) &&
          (!person || (typeof t.assignedTo === 'object' && t.assignedTo?._id === person)),
      ),
    [tasks.data, status, person],
  );

  return (
    <>
      <PageHeader
        title="Team tasks"
        description="Assign work to your team and follow it through."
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
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              className="w-44"
            >
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="in-progress">In progress</option>
              <option value="completed">Done</option>
            </Select>
          )}
        </Field>
        <Field label="Person">
          {(p) => (
            <Select
              {...p}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              className="w-56"
            >
              <option value="">Everyone</option>
              {members.data?.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </FilterBar>
      <Surface>
        {tasks.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : tasks.isError ? (
          <ErrorNote error={tasks.error} onRetry={() => tasks.refetch()} />
        ) : !rows.length ? (
          <EmptyState
            title={
              tasks.data.length ? 'No tasks match these filters' : 'No team tasks yet'
            }
            action={
              !tasks.data.length ? (
                <Button variant="primary" onClick={() => setCreating(true)}>
                  Assign task
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((t) => {
              const who = typeof t.assignedTo === 'object' ? t.assignedTo?.name : '';
              const overdue =
                t.status !== 'completed' && t.dueDate && t.dueDate.slice(0, 10) < today;
              return (
                <li key={t._id}>
                  <button
                    type="button"
                    onClick={() => setEditing(t)}
                    className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-[560]">{t.title}</span>
                      <span
                        className={`text-sm ${overdue ? 'text-absent' : 'text-muted'}`}
                      >
                        {who}
                        {t.dueDate
                          ? `, ${overdue ? 'was due' : 'due'} ${formatWorkDate(t.dueDate)}`
                          : ''}
                        {t.comments?.length
                          ? `, ${plural(t.comments.length, 'comment')}`
                          : ''}
                      </span>
                    </span>
                    <StatusBadge status={t.status} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Surface>
      <TaskForm
        open={creating || Boolean(editing)}
        onOpenChange={(o) => {
          if (!o) {
            setCreating(false);
            setEditing(null);
          }
        }}
        people={members.data ?? []}
        task={editing}
        saving={save.isPending}
        onSave={(v) => save.mutate(v)}
      />
    </>
  );
};

// ---------------- Team notices ----------------
interface TeamNotice {
  _id: string;
  title: string;
  message: string;
  createdAt: string;
  recipients: string[];
  readBy: Array<{ _id: string }>;
  readRate: number;
}

const noticeSchema = z.object({
  title: z.string().trim().min(3, 'Add a short title').max(200),
  message: z.string().trim().min(3, 'Write the notice').max(5000),
});

export const TeamNoticesPage = () => {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<TeamNotice | null>(null);
  const notices = useQuery({
    queryKey: ['team', 'notices'],
    queryFn: async () =>
      (await api.get<{ data: TeamNotice[] }>('/manager/get-notifications')).data,
  });
  const form = useForm<z.infer<typeof noticeSchema>>({
    resolver: zodResolver(noticeSchema),
  });
  const send = useMutation({
    mutationFn: (v: z.infer<typeof noticeSchema>) =>
      api.post('/manager/post-notification', v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team', 'notices'] });
      toast.success('Notice sent to your team');
      form.reset();
      setOpen(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/manager/delete-notification/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team', 'notices'] });
      toast.success('Notice deleted');
      setDeleting(null);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;

  return (
    <>
      <PageHeader
        title="Team notices"
        description="Messages to everyone in your department, and who has read them."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus />
            New notice
          </Button>
        }
      />
      <Surface>
        {notices.isPending ? (
          <div className="p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : notices.isError ? (
          <ErrorNote error={notices.error} onRetry={() => notices.refetch()} />
        ) : !notices.data.length ? (
          <EmptyState title="No notices sent">
            Send your team a notice; it appears in their announcements.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {notices.data.map((n) => (
              <li key={n._id} className="flex items-start gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-[560]">{n.title}</p>
                  <p className="line-clamp-2 text-sm">{n.message}</p>
                  <p className="mt-1 text-xs text-muted tabular">
                    Read by {n.readBy.length} of {n.recipients.length} ({n.readRate}%),
                    sent {formatWhen(n.createdAt)}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setDeleting(n)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Surface>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="New team notice"
          description="Everyone in your department receives it."
          footer={
            <Button
              variant="primary"
              type="submit"
              form="notice-form"
              loading={send.isPending}
            >
              Send notice
            </Button>
          }
        >
          <form
            id="notice-form"
            className="flex flex-col gap-4"
            noValidate
            onSubmit={form.handleSubmit((v) => send.mutate(v))}
          >
            <Field label="Title" error={errors.title?.message}>
              {(p) => <Input {...p} {...form.register('title')} />}
            </Field>
            <Field label="Message" error={errors.message?.message}>
              {(p) => <Textarea {...p} rows={5} {...form.register('message')} />}
            </Field>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this notice?"
        description="It disappears from your team's announcements."
        confirmLabel="Delete notice"
        danger
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting._id)}
      />
    </>
  );
};
