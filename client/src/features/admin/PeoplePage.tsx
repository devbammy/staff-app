import { useEffect, useState } from 'react';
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
import { Plus, Search, Shuffle } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { ConfirmDialog, Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { Avatar, EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  DataTable,
  DetailList,
  FilterBar,
  PageHeader,
  Pagination,
} from '@/components/ui/page';
import { can, useSession } from '@/features/auth/session';
import { formatDate, formatNaira, sentence } from '@/lib/format';
import type { AdminRole, PageMeta, Staff } from '@/lib/types';
import { ADMIN_ROLE_LABEL, deptName, ROLE_LABEL, useDepartments } from './hooks';

const newPassword = () => {
  // Readable temporary password: two words + digits (person changes it at first sign-in)
  const words = [
    'river',
    'kola',
    'harmattan',
    'zuma',
    'niger',
    'adire',
    'baobab',
    'jollof',
    'savanna',
    'eko',
  ];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  const n = 100 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900);
  return `${sentence(pick())}-${pick()}-${n}`;
};

const personSchema = z.object({
  name: z.string().trim().min(2, 'Enter their full name').max(120),
  email: z.string().trim().email('Enter a valid email'),
  role: z.enum(['staff', 'manager', 'siwes']),
  department: z.string().optional(),
  salary: z.coerce.number().min(0, 'Salary can’t be negative'),
  phone: z.string().trim().max(30).optional(),
  gender: z.string().optional(),
  password: z.string().optional(),
});
type PersonValues = z.infer<typeof personSchema>;

const PersonForm = ({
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
  const form = useForm<PersonValues>({ resolver: zodResolver(personSchema) });
  useEffect(() => {
    if (!open) return;
    form.reset({
      name: person?.name ?? '',
      email: person?.email ?? '',
      role: (person?.role === 'admin' ? 'staff' : person?.role) ?? 'staff',
      department:
        (typeof person?.department === 'object'
          ? person?.department?._id
          : person?.department) ?? '',
      salary: person?.salary ?? 0,
      phone: person?.phone ?? '',
      gender: person?.gender ?? '',
      password: person ? '' : newPassword(),
    });
  }, [open, person, form]);

  const save = useMutation({
    mutationFn: (v: PersonValues) => {
      const body: Record<string, unknown> = { ...v, department: v.department || null };
      if (!v.gender) delete body.gender;
      if (person) {
        if (!v.password) delete body.password;
        return api.put(`/admin/update-staff/${person._id}`, body);
      }
      return api.post('/admin/create-staff', body);
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['admin'] });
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={person ? `Edit ${person.name}` : 'Add a person'}
        description={
          person
            ? undefined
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
          className="flex flex-col gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
        >
          <Field label="Full name" error={errors.name?.message}>
            {(p) => <Input {...p} {...form.register('name')} />}
          </Field>
          <Field label="Work email" error={errors.email?.message}>
            {(p) => <Input {...p} type="email" {...form.register('email')} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role" error={errors.role?.message}>
              {(p) => (
                <Select {...p} {...form.register('role')}>
                  <option value="staff">Staff</option>
                  <option value="manager">Team lead</option>
                  <option value="siwes">SIWES / intern</option>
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

const PersonSheet = ({
  id,
  onClose,
  onEdit,
}: {
  id: string;
  onClose: () => void;
  onEdit: (s: Staff) => void;
}) => {
  const qc = useQueryClient();
  const { data: session } = useSession();
  const depts = useDepartments();
  const person = useQuery({
    queryKey: ['admin', 'staff', id],
    queryFn: () => api.get<Staff>(`/admin/get-staff/${id}`),
  });
  const [confirm, setConfirm] = useState(false);
  const [role, setRole] = useState<AdminRole | ''>('');
  useEffect(() => setRole(person.data?.adminRole ?? ''), [person.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });
  const status = useMutation({
    mutationFn: (s: Staff) =>
      s.status === 'terminated'
        ? api.patch(`/admin/reactivate-staff/${s._id}`)
        : api.delete(`/admin/delete-staff/${s._id}`),
    onSuccess: (_d, s) => {
      refresh();
      setConfirm(false);
      toast.success(
        s.status === 'terminated'
          ? `${s.name} reactivated`
          : `${s.name} deactivated. Their records are kept.`,
      );
    },
    onError: (e) => toast.error(e.message),
  });
  const access = useMutation({
    mutationFn: () =>
      api.patch(`/admin/staff/${id}/admin-role`, { adminRole: role || null }),
    onSuccess: () => {
      refresh();
      toast.success(
        role ? `Admin access set to ${ADMIN_ROLE_LABEL[role]}` : 'Admin access removed',
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const s = person.data;
  const dept =
    s &&
    (deptName(s.department) ?? depts.data?.find((d) => d._id === s.department)?.name);
  const manage = can(session, 'staff:manage');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={s?.name ?? 'Person'} description={s?.email}>
        {person.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : person.isError ? (
          <ErrorNote error={person.error} />
        ) : (
          <div className="flex flex-col gap-6">
            <DetailList
              items={[
                ['Status', <StatusBadge key="s" status={s!.status ?? 'active'} />],
                ['Role', ROLE_LABEL[s!.role] ?? s!.role],
                ['Department', dept ?? 'Not assigned'],
                ['Monthly salary', formatNaira(s!.salary)],
                ['Phone', s!.phone || 'Not added'],
                ['Gender', s!.gender ? sentence(s!.gender) : 'Not recorded'],
                ['Joined', formatDate(s!.createdAt)],
              ]}
            />
            {manage ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => onEdit(s!)}>Edit details</Button>
                <Button
                  variant={s!.status === 'terminated' ? 'secondary' : 'danger'}
                  onClick={() => setConfirm(true)}
                >
                  {s!.status === 'terminated' ? 'Reactivate' : 'Deactivate'}
                </Button>
              </div>
            ) : null}
            {can(session, 'roles:manage') && s!.status !== 'terminated' ? (
              <div className="flex flex-col gap-3 border-t border-line pt-5">
                <h3 className="font-[560]">Admin access</h3>
                <p className="text-sm text-muted">
                  HR manages people, leave and settings. Finance runs payroll. Super
                  admins can do everything, including granting access.
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Access level" className="min-w-52 flex-1">
                    {(p) => (
                      <Select
                        {...p}
                        value={role}
                        onChange={(e) => setRole(e.target.value as AdminRole | '')}
                      >
                        <option value="">None (staff only)</option>
                        <option value="hr_admin">HR</option>
                        <option value="finance">Finance</option>
                        <option value="super_admin">Super admin</option>
                      </Select>
                    )}
                  </Field>
                  <Button
                    disabled={role === (s!.adminRole ?? '')}
                    loading={access.isPending}
                    onClick={() => access.mutate()}
                  >
                    Save access
                  </Button>
                </div>
              </div>
            ) : null}
            <ConfirmDialog
              open={confirm}
              onOpenChange={setConfirm}
              title={
                s!.status === 'terminated'
                  ? `Reactivate ${s!.name}?`
                  : `Deactivate ${s!.name}?`
              }
              description={
                s!.status === 'terminated'
                  ? 'They can sign in again. Add them back to a department afterwards.'
                  : 'They lose access immediately and are removed from their department. Attendance, pay and other records are kept.'
              }
              confirmLabel={s!.status === 'terminated' ? 'Reactivate' : 'Deactivate'}
              danger={s!.status !== 'terminated'}
              loading={status.isPending}
              onConfirm={() => status.mutate(s!)}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export const PeoplePage = () => {
  const { data: session } = useSession();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [adding, setAdding] = useState(params.get('new') === '1');
  const focus = params.get('focus');
  const depts = useDepartments();

  // Debounce the search box
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = useQuery({
    queryKey: ['admin', 'staff', 'list', { search, department, role, status, page }],
    queryFn: () =>
      api.get<{ staff: Staff[]; meta: PageMeta }>('/admin/get-all-staff', {
        q: search,
        department,
        role,
        status: status || undefined,
        page,
        limit: 25,
        sort: 'name',
      }),
    placeholderData: keepPreviousData,
  });

  const setFocus = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('focus', id);
    else next.delete('focus');
    next.delete('new');
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="People"
        description={
          list.data
            ? `${list.data.meta.total} ${status === 'terminated' ? 'deactivated' : 'active'} people.`
            : undefined
        }
        actions={
          can(session, 'staff:manage') ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus />
              Add person
            </Button>
          ) : null
        }
      />
      <FilterBar>
        <Field label="Search" className="min-w-64 flex-1">
          {(p) => (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                aria-hidden
              />
              <Input
                {...p}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name or email"
                className="pl-9"
              />
            </div>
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
        <Field label="Role">
          {(p) => (
            <Select
              {...p}
              value={role}
              onChange={(e) => (setRole(e.target.value), setPage(1))}
              className="w-40"
            >
              <option value="">All</option>
              <option value="staff">Staff</option>
              <option value="manager">Team lead</option>
              <option value="siwes">SIWES</option>
            </Select>
          )}
        </Field>
        <Field label="Status">
          {(p) => (
            <Select
              {...p}
              value={status}
              onChange={(e) => (setStatus(e.target.value), setPage(1))}
              className="w-40"
            >
              <option value="">Active</option>
              <option value="terminated">Deactivated</option>
              <option value="all">Everyone</option>
            </Select>
          )}
        </Field>
      </FilterBar>

      <Surface>
        {list.isPending ? (
          <div className="flex flex-col gap-3 p-5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : list.isError ? (
          <ErrorNote error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <>
            <DataTable
              caption="People"
              rows={list.data.staff}
              rowKey={(s) => s._id}
              onRowClick={(s) => setFocus(s._id)}
              empty={
                <EmptyState
                  title={search ? `No one matches “${search}”` : 'No people here yet'}
                />
              }
              columns={[
                {
                  key: 'name',
                  header: 'Name',
                  cell: (s) => (
                    <span className="flex items-center gap-3">
                      <Avatar name={s.name} />
                      <span className="min-w-0">
                        <span className="block font-[560]">{s.name}</span>
                        <span className="block text-sm text-muted">{s.email}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'dept',
                  header: 'Department',
                  cell: (s) =>
                    deptName(s.department) ?? <span className="text-muted">None</span>,
                  secondary: true,
                },
                {
                  key: 'role',
                  header: 'Role',
                  cell: (s) => (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {ROLE_LABEL[s.role] ?? s.role}
                      {s.adminRole ? (
                        <Badge tone="adire">{ADMIN_ROLE_LABEL[s.adminRole]}</Badge>
                      ) : null}
                    </span>
                  ),
                },
                {
                  key: 'salary',
                  header: 'Salary',
                  cell: (s) => formatNaira(s.salary),
                  numeric: true,
                  secondary: true,
                },
                ...(status
                  ? [
                      {
                        key: 'status',
                        header: 'Status',
                        cell: (s: Staff) => <StatusBadge status={s.status ?? 'active'} />,
                      },
                    ]
                  : []),
              ]}
            />
            <Pagination meta={list.data.meta} onPage={setPage} />
          </>
        )}
      </Surface>

      {focus ? (
        <PersonSheet
          id={focus}
          onClose={() => setFocus(null)}
          onEdit={(s) => {
            setFocus(null);
            setEditing(s);
          }}
        />
      ) : null}
      <PersonForm
        person={editing}
        open={adding || Boolean(editing)}
        onOpenChange={(o) => {
          if (!o) {
            setAdding(false);
            setEditing(null);
          }
        }}
      />
    </>
  );
};
