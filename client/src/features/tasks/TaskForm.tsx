import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import type { Task } from '@/lib/types';

const schema = z.object({
  title: z.string().trim().min(3, 'Give the task a short title').max(200),
  description: z.string().trim().max(5000).optional(),
  assignedTo: z.string().min(1, 'Choose who does this'),
  dueDate: z.string().optional(),
  status: z.enum(['pending', 'in-progress', 'completed']).optional(),
});
export type TaskValues = z.infer<typeof schema>;

const idOf = (ref: Task['assignedTo']) =>
  typeof ref === 'object' && ref ? ref._id : (ref ?? '');

/** Create or edit a task. Used by team leads and by admins. */
export const TaskForm = ({
  open,
  onOpenChange,
  people,
  task,
  saving,
  onSave,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  people: Array<{ _id: string; name: string; hint?: string }>;
  task?: Task | null;
  saving?: boolean;
  onSave: (values: TaskValues) => void;
  /** Shown as a secondary danger action when editing */
  onDelete?: () => void;
}) => {
  const form = useForm<TaskValues>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (open) {
      form.reset({
        title: task?.title ?? '',
        description: task?.description ?? '',
        assignedTo: task ? idOf(task.assignedTo) : '',
        dueDate: task?.dueDate?.slice(0, 10) ?? '',
        status: task?.status,
      });
    }
  }, [open, task, form]);
  const { errors } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={task ? 'Edit task' : 'Assign a task'}
        footer={
          <>
            {task && onDelete ? (
              <Button variant="danger" className="sm:mr-auto" onClick={onDelete}>
                Delete task
              </Button>
            ) : null}
            <Button variant="primary" type="submit" form="task-form" loading={saving}>
              {task ? 'Save task' : 'Assign task'}
            </Button>
          </>
        }
      >
        <form
          id="task-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) =>
            onSave({
              ...v,
              dueDate: v.dueDate || undefined,
              status: task ? v.status : undefined,
            }),
          )}
        >
          <Field label="Title" error={errors.title?.message}>
            {(p) => <Input {...p} {...form.register('title')} />}
          </Field>
          <Field label="Details" error={errors.description?.message}>
            {(p) => <Textarea {...p} rows={4} {...form.register('description')} />}
          </Field>
          <Field label="Assigned to" error={errors.assignedTo?.message}>
            {(p) => (
              <Select {...p} {...form.register('assignedTo')}>
                <option value="" disabled>
                  Choose a person
                </option>
                {people.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name}
                    {m.hint ? ` (${m.hint})` : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date" hint="Optional">
              {(p) => <Input {...p} type="date" {...form.register('dueDate')} />}
            </Field>
            {task ? (
              <Field label="Status">
                {(p) => (
                  <Select {...p} {...form.register('status')}>
                    <option value="pending">Pending</option>
                    <option value="in-progress">In progress</option>
                    <option value="completed">Done</option>
                  </Select>
                )}
              </Field>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
