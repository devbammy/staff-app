import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Shuffle } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import type { Staff } from '@/lib/types';
import { useDepartments, useStaffOptions } from '@/features/admin/hooks';
import { EMPLOYMENT_TYPE_LABEL, newPassword } from './hooks';

const dateOnly = (v?: string | null) => (v ? v.slice(0, 10) : '');
const idOf = (v: unknown) =>
  typeof v === 'object' && v ? (v as { _id: string })._id : ((v as string) ?? '');

const personSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter their full name').max(120),
    email: z.string().trim().email('Enter a valid email'),
    role: z.enum(['staff', 'manager', 'siwes']),
    department: z.string().optional(),
    salary: z.coerce.number().min(0, 'Salary can’t be negative'),
    phone: z.string().trim().max(30).optional(),
    gender: z.string().optional(),
    jobTitle: z.string().trim().max(120).optional(),
    grade: z.string().trim().max(40).optional(),
    employmentType: z.string().optional(),
    startDate: z.string().optional(),
    probationEndDate: z.string().optional(),
    manager: z.string().optional(),
    workLocation: z.string().trim().max(120).optional(),
    password: z.string().optional(),
  })
  .refine(
    (v) => !v.probationEndDate || !v.startDate || v.probationEndDate > v.startDate,
    {
      message: 'Probation must end after the start date',
      path: ['probationEndDate'],
    },
  );
type PersonValues = z.infer<typeof personSchema>;

export const PersonForm = ({
  person,
  open,
  onOpenChange,
}: {
  person: Staff | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const qc = useQueryClient();
  const depts = useDepartments(open);
  const people = useStaffOptions(open);
  const form = useForm<PersonValues>({ resolver: zodResolver(personSchema) });
  useEffect(() => {
    if (!open) return;
    form.reset({
      name: person?.name ?? '',
      email: person?.email ?? '',
      role: (person?.role === 'admin' ? 'staff' : person?.role) ?? 'staff',
      department: idOf(person?.department),
      salary: person?.salary ?? 0,
      phone: person?.phone ?? '',
      gender: person?.gender ?? '',
      jobTitle: person?.jobTitle ?? '',
      grade: person?.grade ?? '',
      employmentType: person?.employmentType ?? '',
      startDate: dateOnly(person?.startDate),
      probationEndDate: dateOnly(person?.probationEndDate),
      manager: idOf(person?.manager),
      workLocation: person?.workLocation ?? '',
      password: person ? '' : newPassword(),
    });
  }, [open, person, form]);

  const save = useMutation({
    mutationFn: (v: PersonValues) => {
      const body: Record<string, unknown> = {
        ...v,
        department: v.department || null,
        manager: v.manager || null,
        employmentType: v.employmentType || null,
      };
      if (!v.gender) delete body.gender;
      if (!person) {
        // New person: leave unset dates out instead of clearing them
        if (!v.startDate) delete body.startDate;
        if (!v.probationEndDate) delete body.probationEndDate;
        return api.post('/admin/create-staff', body);
      }
      if (!v.password) delete body.password;
      return api.put(`/admin/update-staff/${person._id}`, body);
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      qc.invalidateQueries({ queryKey: ['directory'] });
      toast.success(
        person
          ? v.password
            ? 'Details saved. They must change the new password at next sign-in.'
            : 'Details saved'
          : `${v.name} added. Share the temporary password with them privately.`,
        { duration: 8000 },
      );
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const { errors } = form.formState;
  const managerOptions = (people.data ?? []).filter((p) => p._id !== person?._id);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        title={person ? `Edit ${person.name}` : 'Add a person'}
        description={
          person
            ? 'For promotions, transfers and pay rises, use Record a change so they appear in the history.'
            : 'They sign in with this email and must change the temporary password first.'
        }
        footer={
          <Button
            variant="primary"
            type="submit"
            form="person-form"
            loading={save.isPending}
          >
            {person ? 'Save details' : 'Add person'}
          </Button>
        }
      >
        <form
          id="person-form"
          className="flex flex-col gap-6"
          noValidate
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
        >
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-3 font-[560]">Person</legend>
            <Field label="Full name" error={errors.name?.message}>
              {(p) => <Input {...p} {...form.register('name')} />}
            </Field>
            <Field label="Work email" error={errors.email?.message}>
              {(p) => <Input {...p} type="email" {...form.register('email')} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone">
                {(p) => <Input {...p} type="tel" {...form.register('phone')} />}
              </Field>
              <Field label="Gender">
                {(p) => (
                  <Select {...p} {...form.register('gender')}>
                    <option value="">Not recorded</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                  </Select>
                )}
              </Field>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-4">
            <legend className="mb-3 font-[560]">Job</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Job title">
                {(p) => <Input {...p} {...form.register('jobTitle')} />}
              </Field>
              <Field label="Grade or level">
                {(p) => <Input {...p} {...form.register('grade')} />}
              </Field>
              <Field label="App role" hint="Team leads see their department.">
                {(p) => (
                  <Select {...p} {...form.register('role')}>
                    <option value="staff">Staff</option>
                    <option value="manager">Team lead</option>
                    <option value="siwes">SIWES / intern</option>
                  </Select>
                )}
              </Field>
              <Field label="Employment type">
                {(p) => (
                  <Select {...p} {...form.register('employmentType')}>
                    <option value="">Not recorded</option>
                    {Object.entries(EMPLOYMENT_TYPE_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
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
              <Field label="Reports to" hint="Leave empty to use the team lead.">
                {(p) => (
                  <Select {...p} {...form.register('manager')}>
                    <option value="">Department team lead</option>
                    {managerOptions.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Start date">
                {(p) => <Input {...p} type="date" {...form.register('startDate')} />}
              </Field>
              <Field
                label="Probation ends"
                hint={person ? undefined : 'Leave empty if there’s no probation.'}
                error={errors.probationEndDate?.message}
              >
                {(p) => (
                  <Input {...p} type="date" {...form.register('probationEndDate')} />
                )}
              </Field>
              <Field label="Work location">
                {(p) => (
                  <Input
                    {...p}
                    placeholder="e.g. Lokoja office"
                    {...form.register('workLocation')}
                  />
                )}
              </Field>
              <Field label="Monthly salary (₦)" error={errors.salary?.message}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1000}
                    {...form.register('salary')}
                  />
                )}
              </Field>
            </div>
          </fieldset>

          <Field
            label={person ? 'Reset password' : 'Temporary password'}
            hint={
              person
                ? 'Leave empty to keep their current password.'
                : 'At least 8 characters, with a letter and a number.'
            }
          >
            {(p) => (
              <div className="flex gap-2">
                <Input
                  {...p}
                  {...form.register('password')}
                  autoComplete="off"
                  className="font-[560]"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Generate a password"
                  onClick={() => form.setValue('password', newPassword())}
                >
                  <Shuffle />
                </Button>
              </div>
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};
