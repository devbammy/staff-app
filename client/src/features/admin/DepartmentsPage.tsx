import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { Avatar, EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { plural } from '@/lib/format';
import type { Staff } from '@/lib/types';
import { type Department, deptName, useDepartments, useStaffOptions } from './hooks';

/** Searchable checkbox list of people. */
const PeoplePicker = ({
  people,
  selected,
  onChange,
  locked,
}: {
  people: Staff[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  locked?: string;
}) => {
  const [q, setQ] = useState('');
  const shown = useMemo(
    () => people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())),
    [people, q],
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          aria-hidden
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a person"
          aria-label="Find a person"
          className="pl-9"
        />
      </div>
      <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-control border border-line">
        {shown.map((p) => {
          const on = selected.has(p._id);
          const elsewhere = !on && deptName(p.department);
          return (
            <li key={p._id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-surface-2">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--adire)]"
                  checked={on}
                  disabled={p._id === locked}
                  onChange={() => {
                    const next = new Set(selected);
                    if (on) next.delete(p._id);
                    else next.add(p._id);
                    onChange(next);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-[560]">{p.name}</span>
                  {p._id === locked ? (
                    <span className="text-xs text-muted">
                      Team lead (always a member)
                    </span>
                  ) : elsewhere ? (
                    <span className="text-xs text-muted">Moves from {elsewhere}</span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">
        {plural(selected.size, 'person', 'people')} selected
      </p>
    </div>
  );
};

const DepartmentDialog = ({
  department,
  mode,
  onClose,
}: {
  department: Department | null;
  mode: 'create' | 'lead' | 'members';
  onClose: () => void;
}) => {
  const qc = useQueryClient();
  const people = useStaffOptions();
  const managers = useMemo(
    () => (people.data ?? []).filter((p) => p.role === 'manager'),
    [people.data],
  );
  const [name, setName] = useState('');
  const [lead, setLead] = useState('');
  const [members, setMembers] = useState<Set<string>>(new Set());
  useEffect(() => {
    setName(department?.name ?? '');
    setLead(department?.teamLead?._id ?? '');
    setMembers(new Set(department?.members.map((m) => m._id) ?? []));
  }, [department]);

  const save = useMutation({
    mutationFn: () => {
      if (mode === 'create') {
        return api.post('/departments', {
          name,
          teamLeadId: lead,
          memberIds: [...members],
        });
      }
      if (mode === 'lead')
        return api.patch(`/departments/${department!._id}/make-team-lead`, {
          teamLeadId: lead,
        });
      return api.patch(`/departments/${department!._id}/update`, {
        memberIds: [...members],
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      toast.success(
        mode === 'create'
          ? `${name} created`
          : mode === 'lead'
            ? 'Team lead changed'
            : 'Members saved',
      );
      onClose();
    },
    onError: (e) => toast.error(e.message, { duration: 8000 }),
  });

  const title =
    mode === 'create'
      ? 'New department'
      : mode === 'lead'
        ? `Team lead for ${department?.name}`
        : `Members of ${department?.name}`;
  const canSave =
    mode === 'members'
      ? true
      : Boolean(lead) && (mode !== 'create' || name.trim().length > 1);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={title}
        description={
          mode === 'lead'
            ? 'Only people with the team lead role can lead. They join this department if they are not already in it.'
            : mode === 'members'
              ? 'Each person belongs to one department; ticking someone moves them here.'
              : undefined
        }
        footer={
          <Button
            variant="primary"
            disabled={!canSave}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {mode === 'create'
              ? 'Create department'
              : mode === 'lead'
                ? 'Change team lead'
                : 'Save members'}
          </Button>
        }
      >
        {people.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="flex flex-col gap-4">
            {mode === 'create' ? (
              <Field label="Name">
                {(p) => (
                  <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />
                )}
              </Field>
            ) : null}
            {mode !== 'members' ? (
              <Field
                label="Team lead"
                hint={
                  !managers.length
                    ? 'No one has the team lead role yet. Change a person’s role in People first.'
                    : undefined
                }
              >
                {(p) => (
                  <Select {...p} value={lead} onChange={(e) => setLead(e.target.value)}>
                    <option value="" disabled>
                      Choose a team lead
                    </option>
                    {managers.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name}
                        {deptName(m.department) &&
                        deptName(m.department) !== department?.name
                          ? ` (${deptName(m.department)})`
                          : ''}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            {mode !== 'lead' ? (
              <PeoplePicker
                people={(people.data ?? []).filter((p) => p.role !== 'admin')}
                selected={members}
                onChange={setMembers}
                locked={mode === 'members' ? department?.teamLead?._id : undefined}
              />
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export const DepartmentsPage = () => {
  const depts = useDepartments();
  const [dialog, setDialog] = useState<{
    mode: 'create' | 'lead' | 'members';
    dept: Department | null;
  } | null>(null);

  return (
    <>
      <PageHeader
        title="Departments"
        description="Who leads each team and who is in it. Team leads see their department’s tasks, notices and attendance."
        actions={
          <Button
            variant="primary"
            onClick={() => setDialog({ mode: 'create', dept: null })}
          >
            <Plus />
            New department
          </Button>
        }
      />
      {depts.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : depts.isError ? (
        <ErrorNote error={depts.error} onRetry={() => depts.refetch()} />
      ) : !depts.data.length ? (
        <Surface>
          <EmptyState
            title="No departments yet"
            action={
              <Button
                variant="primary"
                onClick={() => setDialog({ mode: 'create', dept: null })}
              >
                New department
              </Button>
            }
          >
            Group people into departments, each with a team lead.
          </EmptyState>
        </Surface>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {depts.data.map((d) => (
            <Surface key={d._id} className="flex flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div>
                  <h2 className="text-lg font-bold">{d.name}</h2>
                  <p className="text-sm text-muted">
                    {plural(d.members.length, 'person', 'people')}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDialog({ mode: 'members', dept: d })}
                >
                  Edit members
                </Button>
              </div>
              <div className="flex items-center gap-3 px-5 py-3">
                <Avatar name={d.teamLead?.name} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted">Team lead</p>
                  <p className="truncate font-[560]">{d.teamLead?.name ?? 'None'}</p>
                </div>
                <Button size="sm" onClick={() => setDialog({ mode: 'lead', dept: d })}>
                  Change
                </Button>
              </div>
              {d.members.length ? (
                <ul className="flex flex-wrap gap-1.5 border-t border-line px-5 py-3">
                  {d.members
                    .filter((m) => m._id !== d.teamLead?._id)
                    .map((m) => (
                      <li
                        key={m._id}
                        className="rounded-full bg-surface-2 px-2.5 py-1 text-sm"
                      >
                        {m.name}
                      </li>
                    ))}
                </ul>
              ) : null}
            </Surface>
          ))}
        </div>
      )}
      {dialog ? (
        <DepartmentDialog
          department={dialog.dept}
          mode={dialog.mode}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </>
  );
};
