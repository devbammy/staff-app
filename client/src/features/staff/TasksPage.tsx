import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Textarea } from '@/components/ui/field';
import { EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DetailList,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { formatWhen, formatWorkDate, lagosNow } from '@/lib/format';
import type { Task, TaskStatus } from '@/lib/types';
import { useMyTasks } from './hooks';

const NEXT: Record<TaskStatus, { to: TaskStatus; label: string } | null> = {
  pending: { to: 'in-progress', label: 'Start task' },
  'in-progress': { to: 'completed', label: 'Mark as done' },
  completed: null,
};

const useUpdateTask = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      status?: TaskStatus;
      comment?: string;
    }) => api.put<{ task: Task }>(`/tasks/${id}/update`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  });
};

const TaskSheet = ({ task, onClose }: { task: Task; onClose: () => void }) => {
  const update = useUpdateTask();
  const [comment, setComment] = useState('');
  const next = NEXT[task.status];

  const move = () =>
    next &&
    update.mutate(
      { id: task._id, status: next.to },
      {
        onSuccess: () => {
          toast.success(next.to === 'completed' ? 'Task marked as done' : 'Task started');
          onClose();
        },
        onError: (e) => toast.error(e.message),
      },
    );
  const addComment = () =>
    update.mutate(
      { id: task._id, comment },
      {
        onSuccess: () => {
          toast.success('Comment added');
          setComment('');
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={task.title}
        description={task.assignedByName ? `From ${task.assignedByName}` : undefined}
        footer={
          next ? (
            <Button
              variant="primary"
              loading={update.isPending && !comment}
              onClick={move}
            >
              {next.label}
            </Button>
          ) : null
        }
      >
        <div className="flex flex-col gap-5">
          <DetailList
            items={[
              ['Status', <StatusBadge key="s" status={task.status} />],
              ['Due', task.dueDate ? formatWorkDate(task.dueDate) : 'No due date'],
              ['Assigned', formatWhen(task.createdAt)],
            ]}
          />
          {task.description ? (
            <p className="whitespace-pre-line">{task.description}</p>
          ) : null}
          {task.comments?.length ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-[560]">Comments</h3>
              <ul className="flex flex-col gap-2">
                {task.comments.map((c, i) => (
                  <li key={i} className="rounded-control bg-surface-2 px-3 py-2 text-sm">
                    <p>{c.text}</p>
                    <p className="mt-1 text-xs text-muted">{formatWhen(c.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Field label="Add a comment" hint="Your team lead sees comments on this task.">
            {(p) => (
              <Textarea
                {...p}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
              />
            )}
          </Field>
          <Button
            className="self-start"
            disabled={!comment.trim()}
            loading={update.isPending && Boolean(comment)}
            onClick={addComment}
          >
            Add comment
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const TasksPage = () => {
  const tasks = useMyTasks();
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Read the live task so new comments/status show without reopening
  const selected = tasks.data?.find((t) => t._id === selectedId) ?? null;
  const today = lagosNow().dateKey;

  const groups = useMemo(() => {
    const list = tasks.data ?? [];
    const open = list
      .filter((t) => t.status !== 'completed')
      .sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
    const done = list.filter((t) => t.status === 'completed');
    return { open, done };
  }, [tasks.data]);
  const rows = tab === 'open' ? groups.open : groups.done;

  return (
    <>
      <PageHeader
        title="Tasks"
        description="Work assigned to you by your team lead or HR."
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as 'open' | 'done')}>
        <TabsList>
          <Tab value="open">To do ({groups.open.length})</Tab>
          <Tab value="done">Done ({groups.done.length})</Tab>
        </TabsList>
        {/* The panel for the chosen tab (keeps aria-controls valid) */}
        <TabsContent value={tab}>
          <Surface>
            {tasks.isPending ? (
              <div className="flex flex-col gap-3 p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            ) : tasks.isError ? (
              <ErrorNote error={tasks.error} onRetry={() => tasks.refetch()} />
            ) : !rows.length ? (
              <EmptyState
                title={
                  tab === 'open' ? 'Nothing to do right now' : 'No finished tasks yet'
                }
              >
                {tab === 'open'
                  ? 'When your team lead assigns you work, it appears here.'
                  : null}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((t) => {
                  const overdue =
                    t.status !== 'completed' &&
                    t.dueDate &&
                    t.dueDate.slice(0, 10) < today;
                  return (
                    <li key={t._id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(t._id)}
                        className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-surface-2"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-[560]">{t.title}</span>
                          <span
                            className={
                              overdue ? 'text-sm text-absent' : 'text-sm text-muted'
                            }
                          >
                            {t.dueDate
                              ? `${overdue ? 'Was due' : 'Due'} ${formatWorkDate(t.dueDate)}`
                              : 'No due date'}
                            {t.assignedByName ? `, from ${t.assignedByName}` : ''}
                            {t.comments?.length
                              ? `, ${t.comments.length} comment${t.comments.length > 1 ? 's' : ''}`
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
        </TabsContent>
      </Tabs>
      {selected ? (
        <TaskSheet task={selected} onClose={() => setSelectedId(null)} />
      ) : null}
    </>
  );
};
