import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { Avatar, EmptyState, ErrorNote, Skeleton, Surface } from '@/components/ui/misc';
import {
  FilterBar,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import { plural } from '@/lib/format';
import type { DirectoryPerson } from '@/lib/types';
import { useDirectory } from './hooks';

interface Node {
  person: DirectoryPerson;
  reports: Node[];
}

/** Reporting tree. People whose manager isn't in the list start a branch. */
const buildTree = (people: DirectoryPerson[]): Node[] => {
  const nodes = new Map(people.map((p) => [p._id, { person: p, reports: [] as Node[] }]));
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.person.managerId ? nodes.get(node.person.managerId) : undefined;
    if (parent) parent.reports.push(node);
    else roots.push(node);
  }
  const size = (n: Node): number => n.reports.reduce((s, r) => s + 1 + size(r), 0);
  const sort = (list: Node[]) => {
    list.sort((a, b) => size(b) - size(a) || a.person.name.localeCompare(b.person.name));
    list.forEach((n) => sort(n.reports));
  };
  sort(roots);
  return roots;
};

const countAll = (n: Node): number => n.reports.reduce((s, r) => s + 1 + countAll(r), 0);

const PersonLine = ({ p }: { p: DirectoryPerson }) => (
  <span className="flex min-w-0 items-center gap-3">
    <Avatar name={p.name} photo={{ id: p._id, version: p.photoVersion }} />
    <span className="min-w-0">
      <span className="block truncate font-[560]">{p.name}</span>
      <span className="block truncate text-sm text-muted">
        {[p.jobTitle, p.department?.name].filter(Boolean).join(', ') || 'No title yet'}
      </span>
    </span>
  </span>
);

const TreeNode = ({ node, depth }: { node: Node; depth: number }) => {
  const [open, setOpen] = useState(depth < 1);
  const total = countAll(node);
  return (
    <li
      role="treeitem"
      aria-expanded={node.reports.length ? open : undefined}
      aria-selected={false}
    >
      <div className="flex items-center gap-1 py-1.5">
        {node.reports.length ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={
              open ? `Hide ${node.person.name}’s team` : `Show ${node.person.name}’s team`
            }
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </Button>
        ) : (
          <span className="inline-block size-8" aria-hidden />
        )}
        <PersonLine p={node.person} />
        {node.reports.length ? (
          <span className="ml-2 shrink-0 text-sm text-muted">
            {plural(total, 'person', 'people')}
          </span>
        ) : null}
      </div>
      {open && node.reports.length ? (
        <ul role="group" className="ml-4 border-l border-line pl-3">
          {node.reports.map((r) => (
            <TreeNode key={r.person._id} node={r} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
};

export const DirectoryPage = () => {
  const directory = useDirectory();
  const [q, setQ] = useState('');
  const [department, setDepartment] = useState('');
  const people = useMemo(() => directory.data ?? [], [directory.data]);
  const byId = useMemo(() => new Map(people.map((p) => [p._id, p])), [people]);
  const departments = useMemo(
    () =>
      [
        ...new Map(
          people
            .filter((p) => p.department)
            .map((p) => [p.department!._id, p.department!]),
        ).values(),
      ].sort((a, b) => a.name.localeCompare(b.name)),
    [people],
  );
  const tree = useMemo(() => buildTree(people), [people]);

  const needle = q.trim().toLowerCase();
  const filtered = people.filter(
    (p) =>
      (!department || p.department?._id === department) &&
      (!needle ||
        p.name.toLowerCase().includes(needle) ||
        p.email.toLowerCase().includes(needle) ||
        (p.jobTitle ?? '').toLowerCase().includes(needle)),
  );

  return (
    <>
      <PageHeader
        title="Directory"
        description={
          directory.data
            ? `${plural(people.length, 'person', 'people')} at StarTech.`
            : undefined
        }
      />
      {directory.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : directory.isError ? (
        <ErrorNote error={directory.error} onRetry={() => directory.refetch()} />
      ) : (
        <Tabs defaultValue="list">
          <TabsList>
            <Tab value="list">Everyone</Tab>
            <Tab value="chart">Who reports to whom</Tab>
          </TabsList>
          <TabsContent value="list">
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
                      placeholder="Name, email or job title"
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
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-48"
                  >
                    <option value="">All</option>
                    {departments.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </FilterBar>
            <Surface>
              {filtered.length === 0 ? (
                <EmptyState
                  title={needle ? `No one matches “${q.trim()}”` : 'No one here yet'}
                />
              ) : (
                <ul className="divide-y divide-line">
                  {filtered.map((p) => {
                    const manager = p.managerId ? byId.get(p.managerId) : undefined;
                    return (
                      <li
                        key={p._id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                      >
                        <PersonLine p={p} />
                        <span className="flex flex-col items-start gap-0.5 text-sm sm:items-end">
                          <a
                            href={`mailto:${p.email}`}
                            className="text-adire hover:underline"
                          >
                            {p.email}
                          </a>
                          {manager ? (
                            <span className="text-muted">Reports to {manager.name}</span>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Surface>
          </TabsContent>
          <TabsContent value="chart">
            <Surface className="p-4 sm:p-5">
              <p className="mb-3 text-sm text-muted">
                People report to their team lead unless HR has set someone else.
              </p>
              <ul role="tree" aria-label="Who reports to whom">
                {tree.map((n) => (
                  <TreeNode key={n.person._id} node={n} depth={0} />
                ))}
              </ul>
            </Surface>
          </TabsContent>
        </Tabs>
      )}
    </>
  );
};
