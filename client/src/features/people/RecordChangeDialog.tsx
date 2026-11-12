import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { lagosNow } from '@/lib/format';
import type { EmploymentEventType, Staff } from '@/lib/types';
import { useDepartments, useStaffOptions } from '@/features/admin/hooks';
import { EXIT_REASON_LABEL } from './hooks';

/** Which changes make sense from where the person is now. */
const allowedEvents = (s: Staff): EmploymentEventType[] => {
  if (s.status === 'terminated') return ['rejoined'];
  const stage = s.employmentStage ?? 'confirmed';
  if (stage === 'suspended') return ['reinstated', 'exited'];
  return [
    ...(stage === 'probation' ? (['confirmed', 'probation_extended'] as const) : []),
    'promoted',
    'transferred',
    'salary_change',
    'suspended',
    'exited',
  ];
};

const CHOICE_LABEL: Partial<Record<EmploymentEventType, string>> = {
  confirmed: 'Confirm after probation',
  probation_extended: 'Extend probation',
  promoted: 'Promote (title, grade or pay)',
  transferred: 'Transfer (department, manager or location)',
  salary_change: 'Change salary',
  suspended: 'Suspend',
  reinstated: 'Reinstate',
  exited: 'Record that they left',
  rejoined: 'Record that they rejoined',
};

const BUTTON: Record<EmploymentEventType, string> = {
  hired: 'Record',
  confirmed: 'Confirm',
  probation_extended: 'Extend probation',
  promoted: 'Record promotion',
  transferred: 'Record transfer',
  salary_change: 'Change salary',
  suspended: 'Suspend',
  reinstated: 'Reinstate',
  exited: 'Record exit',
  rejoined: 'Record rejoining',
};

const SUCCESS: Partial<Record<EmploymentEventType, string>> = {
  confirmed: 'Confirmed',
  probation_extended: 'Probation extended',
  promoted: 'Promotion recorded',
  transferred: 'Transfer recorded',
  salary_change: 'Salary changed',
  suspended: 'Suspended. Clock-in is off until they’re reinstated.',
  reinstated: 'Reinstated',
  exited: 'Recorded as left. They can no longer sign in, and their records are kept.',
  rejoined: 'Rejoined. They can sign in again.',
};

interface Values {
  type: EmploymentEventType | '';
  effectiveDate: string;
  jobTitle: string;
  grade: string;
  salary: string;
  department: string;
  manager: string;
  workLocation: string;
  probationEndDate: string;
  exitReason: string;
  note: string;
}

const idOf = (v: unknown) =>
  typeof v === 'object' && v ? (v as { _id: string })._id : ((v as string) ?? '');

export const RecordChangeDialog = ({
  person,
  open,
  onOpenChange,
}: {
  person: Staff;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const depts = useDepartments(open);
  const people = useStaffOptions(open);
  const choices = useMemo(() => allowedEvents(person), [person]);
  const today = lagosNow().dateKey;
  const form = useForm<Values>();
  const type = form.watch('type');

  useEffect(() => {
    if (!open) return;
    form.reset({
      type: choices.length === 1 ? choices[0] : '',
      effectiveDate: today,
      jobTitle: person.jobTitle ?? '',
      grade: person.grade ?? '',
      salary: String(person.salary ?? ''),
      department: idOf(person.department),
      manager: idOf(person.manager),
      workLocation: person.workLocation ?? '',
      probationEndDate: person.probationEndDate?.slice(0, 10) ?? '',
      exitReason: 'resignation',
      note: '',
    });
  }, [open, person, choices, today, form]);

  const save = useMutation({
    mutationFn: (v: Values) => {
      const body: Record<string, unknown> = {
        type: v.type,
        effectiveDate: v.effectiveDate,
        note: v.note || undefined,
      };
      if (v.type === 'promoted') {
        if (v.jobTitle !== (person.jobTitle ?? '')) body.jobTitle = v.jobTitle || null;
        if (v.grade !== (person.grade ?? '')) body.grade = v.grade || null;
        if (Number(v.salary) !== (person.salary ?? 0)) body.salary = Number(v.salary);
      }
      if (v.type === 'salary_change') body.salary = Number(v.salary);
      if (v.type === 'transferred') {
        if (v.department !== idOf(person.department))
          body.department = v.department || null;
        if (v.manager !== idOf(person.manager)) body.manager = v.manager || null;
        if (v.workLocation !== (person.workLocation ?? ''))
          body.workLocation = v.workLocation || null;
      }
      if (v.type === 'probation_extended') body.probationEndDate = v.probationEndDate;
      if (v.type === 'exited') body.exitReason = v.exitReason;
      return api.post(`/people/${person._id}/events`, body);
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      qc.invalidateQueries({ queryKey: ['directory'] });
      toast.success(SUCCESS[v.type as EmploymentEventType] ?? 'Change recorded', {
        duration: 6000,
      });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const managers = (people.data ?? []).filter((p) => p._id !== person._id);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Record a change"
        description={`It’s added to ${person.name}’s history and applied now.`}
        footer={
          <Button
            variant={type === 'exited' || type === 'suspended' ? 'danger' : 'primary'}
            type="submit"
            form="event-form"
            disabled={!type}
            loading={save.isPending}
          >
            {type ? BUTTON[type] : 'Record change'}
          </Button>
        }
      >
        <form
          id="event-form"
          className="flex flex-col gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
        >
          <Field label="What changed">
            {(p) => (
              <Select {...p} {...form.register('type', { required: true })}>
                {choices.length > 1 ? <option value="">Choose a change</option> : null}
                {choices.map((c) => (
                  <option key={c} value={c}>
                    {CHOICE_LABEL[c]}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          {type === 'promoted' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="New job title">
                {(p) => <Input {...p} {...form.register('jobTitle')} />}
              </Field>
              <Field label="New grade">
                {(p) => <Input {...p} {...form.register('grade')} />}
              </Field>
              <Field label="New monthly salary (₦)" className="sm:col-span-2">
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    step={1000}
                    {...form.register('salary')}
                  />
                )}
              </Field>
            </div>
          ) : null}

          {type === 'salary_change' ? (
            <Field
              label="New monthly salary (₦)"
              hint="Payroll uses the salary at the time it’s generated, so record this before running the month."
            >
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0}
                  step={1000}
                  {...form.register('salary')}
                />
              )}
            </Field>
          ) : null}

          {type === 'transferred' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Department">
                {(p) => (
                  <Select {...p} {...form.register('department')}>
                    <option value="">Not assigned</option>
                    {depts.data?.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Reports to">
                {(p) => (
                  <Select {...p} {...form.register('manager')}>
                    <option value="">Department team lead</option>
                    {managers.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Work location" className="sm:col-span-2">
                {(p) => <Input {...p} {...form.register('workLocation')} />}
              </Field>
            </div>
          ) : null}

          {type === 'probation_extended' ? (
            <Field label="Probation now ends">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={today}
                  {...form.register('probationEndDate', { required: true })}
                />
              )}
            </Field>
          ) : null}

          {type === 'exited' ? (
            <Field
              label="Reason"
              hint="They lose access straight away. Attendance, pay and documents are kept."
            >
              {(p) => (
                <Select {...p} {...form.register('exitReason')}>
                  {Object.entries(EXIT_REASON_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}

          {type === 'suspended' ? (
            <p className="text-sm text-muted">
              While suspended they can sign in but can’t clock in, and no absences or
              penalties are recorded.
            </p>
          ) : null}

          {type ? (
            <>
              <Field label="Effective from" hint="Today or earlier.">
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    max={today}
                    {...form.register('effectiveDate')}
                  />
                )}
              </Field>
              <Field
                label={type === 'suspended' ? 'Reason' : 'Note'}
                hint={
                  type === 'suspended'
                    ? 'Required. Only HR can see notes.'
                    : 'Optional. Only HR can see notes.'
                }
              >
                {(p) => (
                  <Textarea
                    {...p}
                    rows={3}
                    {...form.register('note', { required: type === 'suspended' })}
                  />
                )}
              </Field>
            </>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
};
