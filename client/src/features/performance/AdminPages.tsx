import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
} from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { PageHeader, Tab, Tabs, TabsContent, TabsList } from '@/components/ui/page';
import { formatWorkDate, plural } from '@/lib/format';
import { useDepartments, useStaffOptions } from '@/features/admin/hooks';
import { ReviewsAdminPage } from '@/features/admin/WorkPages';
import {
  CYCLE_LABEL,
  RATING_LABEL,
  STAGE_LABEL,
  nameOf,
  useCycle,
  useCycles,
  usePerfMutation,
  usePips,
  useTemplates,
  type CycleStatus,
  type ReviewCycle,
  type ReviewTemplate,
  type Stage,
} from './hooks';
import { NewPipDialog, RatingText, StageBadge } from './components';
import { PipRows } from './StaffPages';

const CYCLE_TONE: Record<CycleStatus, 'neutral' | 'adire' | 'late' | 'ontime'> = {
  draft: 'neutral',
  open: 'adire',
  calibration: 'late',
  closed: 'ontime',
};
const CycleBadge = ({ status }: { status: CycleStatus }) => (
  <Badge tone={CYCLE_TONE[status]}>{CYCLE_LABEL[status]}</Badge>
);

// ======================= page =======================

export const PerformanceAdminPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'cycles';
  return (
    <>
      <PageHeader
        title="Performance"
        description="Review cycles, calibration, improvement plans and monthly check-ins."
      />
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams(v === 'cycles' ? {} : { tab: v }, { replace: true })
        }
      >
        <TabsList>
          <Tab value="cycles">Review cycles</Tab>
          <Tab value="plans">Improvement plans</Tab>
          <Tab value="templates">Templates</Tab>
          <Tab value="checkins">Monthly check-ins</Tab>
        </TabsList>
        <TabsContent value="cycles">
          <CyclesTab />
        </TabsContent>
        <TabsContent value="plans">
          <PlansTab />
        </TabsContent>
        <TabsContent value="templates">
          <TemplatesTab />
        </TabsContent>
        <TabsContent value="checkins">
          <ReviewsAdminPage embedded />
        </TabsContent>
      </Tabs>
    </>
  );
};

// ======================= cycles =======================

const progressText = (c: ReviewCycle) => {
  const s = c.stages ?? {};
  const total = Object.values(s).reduce((a, b) => a + (b ?? 0), 0);
  if (!total) return null;
  const finished = (s.calibration ?? 0) + (s.done ?? 0);
  return `${finished} of ${total} manager reviews in`;
};

const CyclesTab = () => {
  const cycles = useCycles();
  const [creating, setCreating] = useState(false);
  return (
    <Surface>
      <SurfaceHeader
        title="Review cycles"
        action={
          <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New cycle
          </Button>
        }
      />
      {cycles.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : cycles.isError ? (
        <ErrorNote error={cycles.error} onRetry={() => cycles.refetch()} />
      ) : !cycles.data.length ? (
        <EmptyState title="No review cycles yet">
          A cycle reviews everyone (or chosen departments) for a period: self-review,
          manager review, then calibration.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {cycles.data.map((c) => (
            <li
              key={c._id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
            >
              <div className="flex flex-col gap-1">
                <Link
                  to={`/admin/reviews/cycles/${c._id}`}
                  className="font-[560] hover:underline"
                >
                  {c.name}
                </Link>
                <span className="text-sm text-muted">
                  {formatWorkDate(c.periodStart)} to {formatWorkDate(c.periodEnd)}
                  {progressText(c) ? ` · ${progressText(c)}` : ''}
                </span>
              </div>
              <CycleBadge status={c.status} />
            </li>
          ))}
        </ul>
      )}
      <CycleDialog open={creating} onOpenChange={setCreating} />
    </Surface>
  );
};

const CycleDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const templates = useTemplates(open);
  const departments = useDepartments(open);
  const navigate = useNavigate();
  const [f, setF] = useState({
    name: '',
    kind: 'quarterly' as ReviewCycle['kind'],
    periodStart: '',
    periodEnd: '',
    selfDue: '',
    managerDue: '',
    template: '',
    departments: [] as string[],
  });
  const template = f.template || templates.data?.[0]?._id || '';
  const create = usePerfMutation(
    async () => {
      const r = await api.post<{ cycle: ReviewCycle }>('/performance/cycles', {
        ...f,
        template,
        selfDue: f.selfDue || null,
        managerDue: f.managerDue || null,
      });
      navigate(`/admin/reviews/cycles/${r.cycle._id}`);
    },
    'Cycle created as a draft',
    () => onOpenChange(false),
  );
  const ready =
    f.name.trim() &&
    f.periodStart &&
    f.periodEnd &&
    f.periodEnd > f.periodStart &&
    template;
  const toggleDept = (id: string) =>
    setF((x) => ({
      ...x,
      departments: x.departments.includes(id)
        ? x.departments.filter((d) => d !== id)
        : [...x.departments, id],
    }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New review cycle"
        description="It starts as a draft. Nothing is sent until you launch it."
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!ready}
              loading={create.isPending}
              onClick={() => create.mutate(undefined)}
            >
              Create draft
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Field label="Name">
              {(p) => (
                <Input
                  {...p}
                  value={f.name}
                  placeholder="For example: Q4 2026 review"
                  onChange={(e) => setF({ ...f, name: e.target.value })}
                />
              )}
            </Field>
            <Field label="Kind">
              {(p) => (
                <Select
                  {...p}
                  value={f.kind}
                  onChange={(e) =>
                    setF({ ...f, kind: e.target.value as ReviewCycle['kind'] })
                  }
                >
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                  <option value="custom">Other</option>
                </Select>
              )}
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Period starts">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.periodStart}
                  onChange={(e) => setF({ ...f, periodStart: e.target.value })}
                />
              )}
            </Field>
            <Field
              label="Period ends"
              error={
                f.periodEnd && f.periodStart && f.periodEnd <= f.periodStart
                  ? 'Must be after the start'
                  : undefined
              }
            >
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.periodEnd}
                  onChange={(e) => setF({ ...f, periodEnd: e.target.value })}
                />
              )}
            </Field>
            <Field label="Self-reviews due (optional)">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.selfDue}
                  onChange={(e) => setF({ ...f, selfDue: e.target.value })}
                />
              )}
            </Field>
            <Field label="Manager reviews due (optional)">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.managerDue}
                  onChange={(e) => setF({ ...f, managerDue: e.target.value })}
                />
              )}
            </Field>
          </div>
          <Field label="Template">
            {(p) => (
              <Select
                {...p}
                value={template}
                onChange={(e) => setF({ ...f, template: e.target.value })}
              >
                {templates.data?.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({plural(t.competencies.length, 'area')}
                    {t.peerFeedback ? ', with colleague feedback' : ''})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-[560]">Who’s included</legend>
            <p className="text-sm text-muted">
              {f.departments.length
                ? `${plural(f.departments.length, 'department')} chosen.`
                : 'Everyone active.'}{' '}
              Pick departments to narrow it.
            </p>
            <div className="flex flex-wrap gap-2">
              {departments.data?.map((d) => (
                <label
                  key={d._id}
                  className="flex items-center gap-2 rounded-control border border-line px-3 py-1.5 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={f.departments.includes(d._id)}
                    onChange={() => toggleDept(d._id)}
                  />
                  {d.name}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= one cycle: progress + calibration =======================

const Distribution = ({
  rows,
}: {
  rows: Array<{ rating: number; proposed: number; final: number }>;
}) => {
  const max = Math.max(1, ...rows.flatMap((r) => [r.proposed, r.final]));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-4 text-xs text-muted" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-full bg-ink/25" /> Proposed by managers
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-full bg-adire" /> Final
        </span>
      </div>
      <table className="w-full text-sm">
        <caption className="sr-only">
          Ratings proposed by managers and final ratings
        </caption>
        <thead className="sr-only">
          <tr>
            <th>Rating</th>
            <th>Proposed</th>
            <th>Final</th>
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.rating}>
              <th scope="row" className="w-44 py-1.5 pr-3 text-left font-normal">
                <span className="tabular font-[560]">{r.rating}</span>{' '}
                <span className="text-muted">{RATING_LABEL[r.rating]}</span>
              </th>
              <td className="py-1.5">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <div
                      className="h-2 rounded-full bg-ink/25"
                      style={{ width: `${(r.proposed / max) * 100}%` }}
                    />
                    <span className="text-xs tabular text-muted">{r.proposed}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="h-2 rounded-full bg-adire"
                      style={{ width: `${(r.final / max) * 100}%` }}
                    />
                    <span className="text-xs tabular">{r.final}</span>
                  </div>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const FinalRating = ({
  id,
  value,
  proposed,
}: {
  id: string;
  value?: number;
  proposed?: number;
}) => {
  const save = usePerfMutation(
    (finalRating: number) =>
      api.post(`/performance/appraisals/${id}/calibrate`, { finalRating }),
    'Final rating saved',
  );
  return (
    <Select
      aria-label="Final rating"
      className="h-8 w-40 text-sm"
      value={value ?? ''}
      disabled={save.isPending}
      onChange={(e) => save.mutate(Number(e.target.value))}
    >
      <option value="" disabled>
        {proposed ? `Keep ${proposed}` : 'Set'}
      </option>
      {[5, 4, 3, 2, 1].map((n) => (
        <option key={n} value={n}>
          {n} · {RATING_LABEL[n]}
        </option>
      ))}
    </Select>
  );
};

export const CyclePage = () => {
  const { id = '' } = useParams();
  const q = useCycle(id);
  const navigate = useNavigate();
  const [stageFilter, setStageFilter] = useState<'' | Stage>('');
  const [confirm, setConfirm] = useState<
    null | 'launch' | 'calibration' | 'closed' | 'delete'
  >(null);
  const act = usePerfMutation(
    async (what: 'launch' | 'calibration' | 'closed' | 'delete') => {
      if (what === 'launch') return api.post(`/performance/cycles/${id}/launch`);
      if (what === 'delete') {
        await api.delete(`/performance/cycles/${id}`);
        navigate('/admin/reviews');
        return;
      }
      return api.post(`/performance/cycles/${id}/advance`, { to: what });
    },
    (w) =>
      ({
        launch: 'Cycle launched',
        calibration: 'Moved to calibration',
        closed: 'Cycle closed',
        delete: 'Draft deleted',
      })[w],
    () => setConfirm(null),
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { cycle, appraisals, distribution } = q.data;
  const count = (s: Stage) => appraisals.filter((a) => a.stage === s).length;
  const waiting = count('self') + count('manager');
  const rows = stageFilter
    ? appraisals.filter((a) => a.stage === stageFilter)
    : appraisals;
  const canCalibrate = cycle.status === 'open' || cycle.status === 'calibration';

  const confirmText = {
    launch: {
      title: `Launch ${cycle.name}?`,
      body: 'Everyone included gets a review and an email. The template can’t change after this.',
      label: 'Launch cycle',
    },
    calibration: {
      title: 'Move to calibration?',
      body: 'Managers can still send reviews that are in progress. Use this when most are in.',
      label: 'Move to calibration',
    },
    closed: {
      title: `Close ${cycle.name}?`,
      body: 'Final ratings are set (the manager’s, where you haven’t changed it) and people can see their results.',
      label: 'Close cycle',
    },
    delete: {
      title: 'Delete this draft?',
      body: 'It hasn’t been launched, so nobody has seen it.',
      label: 'Delete draft',
    },
  };

  return (
    <>
      <PageHeader
        back={
          <Link
            to="/admin/reviews"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Review cycles
          </Link>
        }
        title={cycle.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <CycleBadge status={cycle.status} />
            {formatWorkDate(cycle.periodStart)} to {formatWorkDate(cycle.periodEnd)}
            {cycle.departments.length
              ? ` · ${(cycle.departments as Array<{ name: string }>).map((d) => d.name).join(', ')}`
              : ' · Everyone'}
          </span>
        }
        actions={
          cycle.status === 'draft' ? (
            <>
              <Button variant="danger" onClick={() => setConfirm('delete')}>
                Delete draft
              </Button>
              <Button variant="primary" onClick={() => setConfirm('launch')}>
                Launch cycle
              </Button>
            </>
          ) : cycle.status === 'closed' ? null : (
            <>
              {cycle.status === 'open' ? (
                <Button onClick={() => setConfirm('calibration')}>
                  Move to calibration
                </Button>
              ) : null}
              <Button
                variant="primary"
                disabled={waiting > 0}
                onClick={() => setConfirm('closed')}
              >
                Close cycle
              </Button>
            </>
          )
        }
      />

      {cycle.status === 'draft' ? (
        <Surface className="p-5">
          <p className="max-w-prose text-muted">
            This cycle is a draft. When you launch it, everyone included gets a review
            {cycle.selfDue
              ? `, with self-reviews due ${formatWorkDate(cycle.selfDue)}`
              : ''}
            .
          </p>
        </Surface>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
            <Surface className="p-5">
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {(['self', 'manager', 'calibration', 'done'] as Stage[]).map((s) => (
                  <div key={s} className="flex flex-col gap-0.5">
                    <dt className="text-sm text-muted">{STAGE_LABEL[s]}</dt>
                    <dd className="text-2xl font-bold tabular">{count(s)}</dd>
                  </div>
                ))}
              </dl>
              {waiting && canCalibrate ? (
                <p className="mt-4 text-sm text-muted">
                  {plural(waiting, 'review')} still {waiting === 1 ? 'needs' : 'need'} a
                  self or manager review before the cycle can close.
                </p>
              ) : null}
            </Surface>
            <Surface className="p-5">
              <h2 className="mb-3 font-[560]">Rating spread</h2>
              <Distribution rows={distribution} />
            </Surface>
          </div>

          <Surface>
            <SurfaceHeader
              title="People"
              action={
                <Select
                  aria-label="Filter by stage"
                  className="h-8 w-44 text-sm"
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value as Stage | '')}
                >
                  <option value="">All stages</option>
                  {(['self', 'manager', 'calibration', 'done'] as Stage[]).map((s) => (
                    <option key={s} value={s}>
                      {STAGE_LABEL[s]}
                    </option>
                  ))}
                </Select>
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-line text-left text-muted">
                    <th className="px-5 py-2 font-normal">Person</th>
                    <th className="px-3 py-2 font-normal">Manager</th>
                    <th className="px-3 py-2 font-normal">Stage</th>
                    <th className="px-3 py-2 font-normal">Proposed</th>
                    <th className="px-3 py-2 font-normal">Final</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((a) => (
                    <tr key={a._id}>
                      <td className="px-5 py-3">
                        <Link
                          to={`/reviews/${a._id}`}
                          className="font-[560] hover:underline"
                        >
                          {a.staff.name}
                        </Link>
                        <div className="text-xs text-muted">
                          {a.staff.department?.name ?? a.staff.jobTitle ?? ''}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {nameOf(a.manager) || <span className="text-muted">HR</span>}
                      </td>
                      <td className="px-3 py-3">
                        <StageBadge stage={a.stage} />
                      </td>
                      <td className="px-3 py-3">
                        <RatingText value={a.managerReview?.overall} />
                      </td>
                      <td className="px-3 py-3">
                        {a.stage === 'calibration' ? (
                          <FinalRating
                            id={a._id}
                            value={a.calibration?.finalRating}
                            proposed={a.managerReview?.overall}
                          />
                        ) : (
                          <RatingText value={a.calibration?.finalRating} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        </div>
      )}
      {confirm ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title={confirmText[confirm].title}
          description={confirmText[confirm].body}
          confirmLabel={confirmText[confirm].label}
          danger={confirm === 'delete'}
          loading={act.isPending}
          onConfirm={() => act.mutate(confirm)}
        />
      ) : null}
    </>
  );
};

// ======================= plans =======================

const PlansTab = () => {
  const pips = usePips();
  const people = useStaffOptions();
  const [open, setOpen] = useState(false);
  return (
    <Surface>
      <SurfaceHeader
        title="Improvement plans"
        action={
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus />
            Start a plan
          </Button>
        }
      />
      {pips.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : pips.isError ? (
        <ErrorNote error={pips.error} onRetry={() => pips.refetch()} />
      ) : (
        <PipRows pips={pips.data} />
      )}
      <NewPipDialog open={open} onOpenChange={setOpen} people={people.data ?? []} />
    </Surface>
  );
};

// ======================= templates =======================

const TemplatesTab = () => {
  const templates = useTemplates();
  const [editing, setEditing] = useState<ReviewTemplate | 'new' | null>(null);
  const archive = usePerfMutation(
    (id: string) => api.post(`/performance/templates/${id}/archive`),
    'Template archived',
  );
  return (
    <Surface>
      <SurfaceHeader
        title="Templates"
        action={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus />
            New template
          </Button>
        }
      />
      {templates.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : templates.isError ? (
        <ErrorNote error={templates.error} onRetry={() => templates.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          {templates.data.map((t) => (
            <li key={t._id} className="flex flex-col gap-2 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-[560]">{t.name}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>
                    Edit
                  </Button>
                  {templates.data.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted"
                      onClick={() => archive.mutate(t._id)}
                    >
                      Archive
                    </Button>
                  ) : null}
                </div>
              </div>
              <p className="text-sm text-muted">
                {t.competencies.map((c) => c.name).join(', ')}
              </p>
              <p className="text-xs text-muted">
                {[
                  t.selfReview ? 'Self-review' : 'No self-review',
                  t.includeGoals ? 'shows goals' : null,
                  t.peerFeedback ? 'colleague feedback' : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            </li>
          ))}
        </ul>
      )}
      <TemplateDialog
        open={editing !== null}
        template={editing === 'new' ? null : editing}
        onOpenChange={(o) => !o && setEditing(null)}
      />
    </Surface>
  );
};

const TemplateDialog = ({
  open,
  template,
  onOpenChange,
}: {
  open: boolean;
  template: ReviewTemplate | null;
  onOpenChange: (o: boolean) => void;
}) => {
  const blank = {
    name: '',
    competencies: [{ name: '', description: '' }] as Array<{
      key?: string;
      name: string;
      description?: string;
    }>,
    selfReview: true,
    includeGoals: true,
    peerFeedback: false,
  };
  const [f, setF] = useState(blank);
  const [seeded, setSeeded] = useState<string | null>(null);
  const k = template?._id ?? 'new';
  if (open && seeded !== k) {
    setSeeded(k);
    setF(
      template
        ? { ...template, competencies: template.competencies.map((c) => ({ ...c })) }
        : blank,
    );
  }
  if (!open && seeded) setSeeded(null);
  const save = usePerfMutation(
    () => {
      const body = {
        name: f.name,
        selfReview: f.selfReview,
        includeGoals: f.includeGoals,
        peerFeedback: f.peerFeedback,
        competencies: f.competencies
          .filter((c) => c.name.trim())
          .map((c) => ({ key: c.key, name: c.name, description: c.description || null })),
      };
      return template
        ? api.put(`/performance/templates/${template._id}`, body)
        : api.post('/performance/templates', body);
    },
    template ? 'Template saved' : 'Template added',
    () => onOpenChange(false),
  );
  const setC = (i: number, patch: Partial<{ name: string; description: string }>) =>
    setF({
      ...f,
      competencies: f.competencies.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={template ? 'Edit template' : 'New template'}
        description="Changes apply to cycles you launch from now on."
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!f.name.trim() || !f.competencies.some((c) => c.name.trim())}
              loading={save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              Save template
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            )}
          </Field>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-[560]">
              Areas people are rated on (1–5)
            </legend>
            {f.competencies.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] gap-2">
                <div className="flex flex-col gap-2">
                  <Input
                    aria-label={`Area ${i + 1}`}
                    placeholder="Area"
                    value={c.name}
                    onChange={(e) => setC(i, { name: e.target.value })}
                  />
                  <Textarea
                    aria-label={`Area ${i + 1} description`}
                    rows={1}
                    placeholder="What good looks like (optional)"
                    value={c.description ?? ''}
                    onChange={(e) => setC(i, { description: e.target.value })}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove area ${i + 1}`}
                  disabled={f.competencies.length === 1}
                  onClick={() =>
                    setF({ ...f, competencies: f.competencies.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            {f.competencies.length < 12 ? (
              <div>
                <Button
                  size="sm"
                  onClick={() =>
                    setF({
                      ...f,
                      competencies: [...f.competencies, { name: '', description: '' }],
                    })
                  }
                >
                  <Plus />
                  Add an area
                </Button>
              </div>
            ) : null}
          </fieldset>
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-1 font-[560]">Steps</legend>
            {(
              [
                ['selfReview', 'People rate themselves first'],
                ['includeGoals', 'Show their goals in the review'],
                ['peerFeedback', 'Managers can ask colleagues for feedback'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={f[key]}
                  onChange={(e) => setF({ ...f, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
};
