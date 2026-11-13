import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ExternalLink, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
} from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import {
  DetailList,
  PageHeader,
  Tab,
  Tabs,
  TabsContent,
  TabsList,
} from '@/components/ui/page';
import {
  formatDate,
  formatNaira,
  formatWhen,
  formatWorkDate,
  plural,
} from '@/lib/format';
import { can, useSession } from '@/features/auth/session';
import {
  OWNER_LABEL,
  PIPELINE,
  REQ_LABEL,
  STAGE_LABEL,
  TYPE_LABEL,
  nameOf,
  useChecklistTemplates,
  useChecklists,
  useHiringMutation,
  useMyInterviews,
  useOpenJobs,
  useRequisition,
  useRequisitions,
  type ChecklistTemplate,
  type ItemOwner,
  type ReqStatus,
  type Requisition,
  type Stage,
} from './hooks';
import { CandidateDialog, RequisitionDialog, StartOffboardingDialog } from './dialogs';

const REQ_TONE: Record<ReqStatus, Tone> = {
  draft: 'neutral',
  pending: 'late',
  approved: 'adire',
  rejected: 'absent',
  open: 'ontime',
  on_hold: 'late',
  filled: 'adire',
  closed: 'neutral',
};
export const ReqBadge = ({ status }: { status: ReqStatus }) => (
  <Badge tone={REQ_TONE[status]}>{REQ_LABEL[status]}</Badge>
);

const salaryRange = (r: Requisition) =>
  r.salaryMin != null && r.salaryMax != null
    ? `${formatNaira(r.salaryMin)} to ${formatNaira(r.salaryMax)}`
    : r.salaryMin != null
      ? `From ${formatNaira(r.salaryMin)}`
      : r.salaryMax != null
        ? `Up to ${formatNaira(r.salaryMax)}`
        : 'Not set';

const activeCount = (r: Requisition) =>
  (r.stages?.applied ?? 0) +
  (r.stages?.screening ?? 0) +
  (r.stages?.interview ?? 0) +
  (r.stages?.offer ?? 0);

// ======================= hub =======================

/**
 * Hiring hub: tabs depend on who you are. Everyone sees open jobs (to
 * refer someone) and their interviews; team leads and HR see jobs;
 * HR and finance see onboarding and offboarding.
 */
export const HiringPage = () => {
  const session = useSession().data;
  const recruiter = can(session, 'recruitment:manage');
  const approver = can(session, 'recruitment:approve');
  const lead = Boolean(session?.isTeamLead);
  const seesJobs = recruiter || approver || lead;
  const seesChecklists = recruiter || can(session, 'payroll:manage');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? (seesJobs ? 'jobs' : 'open');
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title={seesJobs ? 'Hiring' : 'Open jobs'}
        description={
          seesJobs
            ? 'Requests to hire, candidates, interviews, offers, and people joining or leaving.'
            : 'Jobs we’re hiring for. Know someone good? Refer them.'
        }
        actions={
          lead || recruiter ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus />
              Request to hire
            </Button>
          ) : null
        }
      />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList>
          {seesJobs ? <Tab value="jobs">Jobs</Tab> : null}
          <Tab value="interviews">My interviews</Tab>
          <Tab value="open">{seesJobs ? 'Refer someone' : 'Open jobs'}</Tab>
          {seesChecklists ? <Tab value="onboarding">Joining</Tab> : null}
          {seesChecklists ? <Tab value="offboarding">Leaving</Tab> : null}
          {recruiter ? <Tab value="templates">Checklists</Tab> : null}
        </TabsList>
        {seesJobs ? (
          <TabsContent value="jobs">
            <JobsTab />
          </TabsContent>
        ) : null}
        <TabsContent value="interviews">
          <InterviewsTab />
        </TabsContent>
        <TabsContent value="open">
          <OpenJobsTab />
        </TabsContent>
        {seesChecklists ? (
          <>
            <TabsContent value="onboarding">
              <ChecklistsTab kind="onboarding" canStart={false} />
            </TabsContent>
            <TabsContent value="offboarding">
              <ChecklistsTab kind="offboarding" canStart={recruiter} />
            </TabsContent>
          </>
        ) : null}
        {recruiter ? (
          <TabsContent value="templates">
            <TemplatesTab />
          </TabsContent>
        ) : null}
      </Tabs>
      <RequisitionDialog open={creating} onOpenChange={setCreating} />
    </>
  );
};

const JobsTab = () => {
  const q = useRequisitions();
  const [filter, setFilter] = useState<'active' | 'pending' | 'all'>('active');
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { requisitions, canApprove } = q.data;
  const waiting = requisitions.filter((r) => r.status === 'pending');
  const shown = requisitions.filter((r) =>
    filter === 'all'
      ? true
      : filter === 'pending'
        ? r.status === 'pending'
        : !['closed', 'filled', 'rejected'].includes(r.status),
  );
  return (
    <div className="flex flex-col gap-4">
      {canApprove && waiting.length ? (
        <Surface className="flex flex-wrap items-center justify-between gap-3 border-late/40 p-4">
          <span>
            <span className="font-[560]">{plural(waiting.length, 'request')}</span>{' '}
            waiting for your approval.
          </span>
          <Button size="sm" onClick={() => setFilter('pending')}>
            Show them
          </Button>
        </Surface>
      ) : null}
      <Surface>
        <SurfaceHeader
          title="Jobs"
          action={
            <Select
              aria-label="Show"
              className="h-8 w-44 text-sm"
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
            >
              <option value="active">Active</option>
              <option value="pending">Waiting for approval</option>
              <option value="all">All, including closed</option>
            </Select>
          }
        />
        {shown.length ? (
          <ul className="divide-y divide-line">
            {shown.map((r) => (
              <li
                key={r._id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <Link
                    to={`/hiring/jobs/${r._id}`}
                    className="font-[560] hover:underline"
                  >
                    {r.title}
                    {r.headcount > 1 ? ` (${r.headcount})` : ''}
                  </Link>
                  <span className="text-sm text-muted">
                    {nameOf(r.department)}
                    {r.status === 'open' || r.status === 'on_hold'
                      ? ` · ${plural(activeCount(r), 'candidate')} in progress`
                      : ''}
                    {r.hired ? ` · ${r.hired} hired` : ''}
                  </span>
                </div>
                <ReqBadge status={r.status} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No jobs here">
            Team leads and HR can raise a request to hire.
          </EmptyState>
        )}
      </Surface>
    </div>
  );
};

const InterviewsTab = () => {
  const q = useMyInterviews();
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const now = Date.now();
  const upcoming = q.data.filter(
    (i) => new Date(i.scheduledAt).getTime() > now - 60 * 60 * 1000 && !i.scorecardSent,
  );
  const past = q.data.filter((i) => !upcoming.includes(i));
  const row = (i: (typeof q.data)[number]) => (
    <li
      key={i._id}
      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
    >
      <div className="flex flex-col gap-1">
        <span className="font-[560]">
          {i.candidate.name}{' '}
          <span className="font-normal text-muted">for {i.requisition.title}</span>
        </span>
        <span className="text-sm text-muted">
          {formatWhen(i.scheduledAt)} · {i.durationMinutes} min ·{' '}
          {i.mode === 'video' ? 'Video' : i.mode === 'phone' ? 'Phone' : 'In person'}
          {i.location ? ` · ${i.location}` : ''}
        </span>
      </div>
      <Button
        asChild
        variant={
          !i.scorecardSent && new Date(i.scheduledAt).getTime() < now
            ? 'primary'
            : 'secondary'
        }
      >
        <Link to={`/hiring/applications/${i.application}`}>
          {i.scorecardSent
            ? 'View'
            : new Date(i.scheduledAt).getTime() < now
              ? 'Fill in scorecard'
              : 'Prepare'}
        </Link>
      </Button>
    </li>
  );
  return (
    <div className="flex flex-col gap-6">
      <Surface>
        <SurfaceHeader title="Coming up and to score" />
        {upcoming.length ? (
          <ul className="divide-y divide-line">{upcoming.map(row)}</ul>
        ) : (
          <EmptyState title="No interviews coming up">
            When someone adds you to an interview, it shows here and you get an email.
          </EmptyState>
        )}
      </Surface>
      {past.length ? (
        <Surface>
          <SurfaceHeader title="Done" />
          <ul className="divide-y divide-line">{past.map(row)}</ul>
        </Surface>
      ) : null}
    </div>
  );
};

const OpenJobsTab = () => {
  const q = useOpenJobs();
  const [referFor, setReferFor] = useState<{ id: string; title: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  return (
    <Surface>
      {q.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.map((j) => (
            <li key={j._id} className="flex flex-col gap-3 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-[560]">{j.title}</span>
                  <span className="text-sm text-muted">
                    {j.department.name} · {TYPE_LABEL[j.employmentType]}
                    {j.location ? ` · ${j.location}` : ''}
                  </span>
                </div>
                <div className="flex gap-2">
                  {j.description || j.requirements ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-expanded={expanded === j._id}
                      onClick={() => setExpanded(expanded === j._id ? null : j._id)}
                    >
                      {expanded === j._id ? 'Hide details' : 'Details'}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    onClick={() => setReferFor({ id: j._id, title: j.title })}
                  >
                    Refer someone
                  </Button>
                </div>
              </div>
              {expanded === j._id ? (
                <div className="flex max-w-prose flex-col gap-3 text-sm">
                  {j.description ? (
                    <p className="whitespace-pre-line">{j.description}</p>
                  ) : null}
                  {j.requirements ? (
                    <div>
                      <p className="font-[560]">What we’re looking for</p>
                      <p className="whitespace-pre-line">{j.requirements}</p>
                    </div>
                  ) : null}
                  {j.public && j.slug ? (
                    <a
                      href={`/careers/${j.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-adire hover:underline"
                    >
                      Public posting <ExternalLink className="size-3.5" />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No open jobs right now">Check back later.</EmptyState>
      )}
      {referFor ? (
        <CandidateDialog
          open
          onOpenChange={(o) => !o && setReferFor(null)}
          requisitionId={referFor.id}
          jobTitle={referFor.title}
          referral
        />
      ) : null}
    </Surface>
  );
};

const ChecklistsTab = ({
  kind,
  canStart,
}: {
  kind: 'onboarding' | 'offboarding';
  canStart: boolean;
}) => {
  const [status, setStatus] = useState('open');
  const q = useChecklists(kind, status);
  const [starting, setStarting] = useState(false);
  return (
    <Surface>
      <SurfaceHeader
        title={kind === 'onboarding' ? 'People joining' : 'People leaving'}
        action={
          <div className="flex gap-2">
            <Select
              aria-label="Show"
              className="h-8 w-36 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="open">In progress</option>
              <option value="complete">Complete</option>
              <option value="all">All</option>
            </Select>
            {canStart ? (
              <Button size="sm" onClick={() => setStarting(true)}>
                <Plus />
                Start offboarding
              </Button>
            ) : null}
          </div>
        }
      />
      {q.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.map((c) => (
            <li
              key={c._id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
            >
              <div className="flex flex-col gap-1">
                <Link to={`/checklists/${c._id}`} className="font-[560] hover:underline">
                  {c.staff.name}
                </Link>
                <span className="text-sm text-muted">
                  {kind === 'onboarding' ? 'Starts' : 'Last day'} {formatWorkDate(c.date)}
                  {c.buddy ? ` · Buddy: ${c.buddy.name}` : ''}
                </span>
              </div>
              <span className="flex items-center gap-3 text-sm">
                {c.overdue ? <Badge tone="absent">{c.overdue} overdue</Badge> : null}
                <span className="tabular text-muted">
                  {c.done} of {c.total} done
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title={
            kind === 'onboarding'
              ? 'No one joining right now'
              : 'No one leaving right now'
          }
        >
          {kind === 'onboarding'
            ? 'Hiring someone from an accepted offer starts their onboarding checklist.'
            : 'Start offboarding when someone resigns or their contract is ending.'}
        </EmptyState>
      )}
      {canStart ? (
        <StartOffboardingDialog open={starting} onOpenChange={setStarting} />
      ) : null}
    </Surface>
  );
};

const TemplatesTab = () => {
  const q = useChecklistTemplates();
  const [editing, setEditing] = useState<ChecklistTemplate | null>(null);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="flex flex-col gap-6">
      {q.data.map((t) => (
        <Surface key={t._id}>
          <SurfaceHeader
            title={`${t.kind === 'onboarding' ? 'Joining' : 'Leaving'}: ${t.name}`}
            action={
              <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>
                Edit
              </Button>
            }
          />
          <ul className="divide-y divide-line">
            {t.items.map((i, n) => (
              <li
                key={i._id ?? n}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <span>{i.title}</span>
                <span className="text-muted">
                  {OWNER_LABEL[i.owner]} ·{' '}
                  {i.dueOffsetDays === 0
                    ? t.kind === 'onboarding'
                      ? 'first day'
                      : 'last day'
                    : `${Math.abs(i.dueOffsetDays)} ${Math.abs(i.dueOffsetDays) === 1 ? 'day' : 'days'} ${i.dueOffsetDays < 0 ? 'before' : 'after'}`}
                </span>
              </li>
            ))}
          </ul>
        </Surface>
      ))}
      {editing ? (
        <TemplateDialog template={editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
};

const TemplateDialog = ({
  template,
  onClose,
}: {
  template: ChecklistTemplate;
  onClose: () => void;
}) => {
  const [items, setItems] = useState(template.items.map((i) => ({ ...i })));
  const save = useHiringMutation(
    () =>
      api.put(`/recruitment/checklist-templates/${template._id}`, {
        name: template.name,
        items: items
          .filter((i) => i.title.trim())
          .map(({ title, description, owner, dueOffsetDays }) => ({
            title,
            description: description || null,
            owner,
            dueOffsetDays,
          })),
      }),
    'Checklist saved. New checklists use it; existing ones don’t change.',
    onClose,
  );
  const set = (n: number, patch: Partial<(typeof items)[number]>) =>
    setItems(items.map((x, i) => (i === n ? { ...x, ...patch } : x)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Edit ${template.name}`}
        description={`Days are counted from the ${template.kind === 'onboarding' ? 'first day' : 'last day'}; negative means before.`}
        className="sm:w-[min(48rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              loading={save.isPending}
              disabled={!items.some((i) => i.title.trim())}
              onClick={() => save.mutate(undefined)}
            >
              Save checklist
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {items.map((i, n) => (
            <div
              key={n}
              className="grid grid-cols-[1fr_8rem_5rem_auto] items-center gap-2"
            >
              <input
                aria-label={`Item ${n + 1}`}
                className="h-10 rounded-control border border-line bg-surface px-3 text-sm"
                value={i.title}
                onChange={(e) => set(n, { title: e.target.value })}
              />
              <Select
                aria-label={`Item ${n + 1} owner`}
                value={i.owner}
                onChange={(e) => set(n, { owner: e.target.value as ItemOwner })}
              >
                {Object.entries(OWNER_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
              <input
                aria-label={`Item ${n + 1} days`}
                type="number"
                min={-90}
                max={180}
                className="h-10 rounded-control border border-line bg-surface px-3 text-sm tabular"
                value={i.dueOffsetDays}
                onChange={(e) => set(n, { dueOffsetDays: Number(e.target.value) })}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove item ${n + 1}`}
                onClick={() => setItems(items.filter((_, x) => x !== n))}
              >
                ×
              </Button>
            </div>
          ))}
          <div>
            <Button
              size="sm"
              onClick={() =>
                setItems([...items, { title: '', owner: 'hr', dueOffsetDays: 0 }])
              }
            >
              <Plus />
              Add an item
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= one job =======================

const STAGE_TONE: Record<Stage, Tone> = {
  applied: 'neutral',
  screening: 'adire',
  interview: 'adire',
  offer: 'late',
  hired: 'ontime',
  rejected: 'absent',
  withdrawn: 'neutral',
};
export const StageBadge = ({ stage }: { stage: Stage }) => (
  <Badge tone={STAGE_TONE[stage]}>{STAGE_LABEL[stage]}</Badge>
);

export const RequisitionPage = () => {
  const { id = '' } = useParams();
  const q = useRequisition(id);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState<'approved' | 'rejected' | null>(null);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<null | 'close' | 'hold'>(null);
  const [showClosed, setShowClosed] = useState(false);
  const act = useHiringMutation(
    (what: { kind: 'submit' | 'publish' | 'decide' | 'status'; value?: unknown }) => {
      if (what.kind === 'submit')
        return api.post(`/recruitment/requisitions/${id}/submit`);
      if (what.kind === 'publish')
        return api.post(`/recruitment/requisitions/${id}/publish`, {
          public: what.value,
        });
      if (what.kind === 'decide')
        return api.post(`/recruitment/requisitions/${id}/decision`, {
          decision: what.value,
          note: note || null,
        });
      return api.post(`/recruitment/requisitions/${id}/status`, { status: what.value });
    },
    (w) =>
      w.kind === 'submit'
        ? 'Sent for approval'
        : w.kind === 'publish'
          ? w.value
            ? 'Posted, including on the careers page'
            : 'Posted internally'
          : w.kind === 'decide'
            ? w.value === 'approved'
              ? 'Approved'
              : 'Sent back'
            : w.value === 'closed'
              ? 'Job closed'
              : 'Put on hold',
    () => {
      setDeciding(null);
      setConfirm(null);
      setNote('');
    },
  );

  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { requisition: r, applications, canManage, canRun, canApprove } = q.data;
  const active = applications.filter((a) => PIPELINE.includes(a.stage));
  const closedApps = applications.filter((a) => !PIPELINE.includes(a.stage));
  const editable = canRun && (['draft', 'rejected'].includes(r.status) || canManage);

  return (
    <>
      <PageHeader
        back={
          <Link
            to="/hiring"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Hiring
          </Link>
        }
        title={r.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <ReqBadge status={r.status} />
            {nameOf(r.department)} · {TYPE_LABEL[r.employmentType]}
            {r.headcount > 1 ? ` · ${r.headcount} people` : ''}
            {r.public && r.status === 'open' && r.slug ? (
              <a
                href={`/careers/${r.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-adire hover:underline"
              >
                Careers page <ExternalLink className="size-3.5" />
              </a>
            ) : null}
          </span>
        }
        actions={
          <>
            {editable && !['closed', 'filled'].includes(r.status) ? (
              <Button onClick={() => setEditing(true)}>Edit</Button>
            ) : null}
            {canRun && ['draft', 'rejected'].includes(r.status) ? (
              <Button
                variant="primary"
                loading={act.isPending}
                onClick={() => act.mutate({ kind: 'submit' })}
              >
                Send for approval
              </Button>
            ) : null}
            {canApprove ? (
              <>
                <Button variant="danger" onClick={() => setDeciding('rejected')}>
                  Send back
                </Button>
                <Button variant="primary" onClick={() => setDeciding('approved')}>
                  Approve
                </Button>
              </>
            ) : null}
            {canManage && ['approved', 'on_hold'].includes(r.status) ? (
              <>
                <Button
                  loading={act.isPending && act.variables?.value === false}
                  onClick={() => act.mutate({ kind: 'publish', value: false })}
                >
                  Post internally
                </Button>
                <Button
                  variant="primary"
                  loading={act.isPending && act.variables?.value === true}
                  onClick={() => act.mutate({ kind: 'publish', value: true })}
                >
                  Post on careers page
                </Button>
              </>
            ) : null}
            {canManage && r.status === 'open' ? (
              <>
                {!r.public ? (
                  <Button onClick={() => act.mutate({ kind: 'publish', value: true })}>
                    Add to careers page
                  </Button>
                ) : (
                  <Button onClick={() => act.mutate({ kind: 'publish', value: false })}>
                    Remove from careers page
                  </Button>
                )}
                <Button onClick={() => setConfirm('hold')}>Put on hold</Button>
              </>
            ) : null}
            {canManage && !['closed'].includes(r.status) ? (
              <Button variant="danger" onClick={() => setConfirm('close')}>
                Close
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {r.status === 'open' || active.length ? (
            <Surface>
              <SurfaceHeader
                title="Candidates"
                action={
                  canRun && r.status === 'open' ? (
                    <Button size="sm" onClick={() => setAdding(true)}>
                      <Plus />
                      Add a candidate
                    </Button>
                  ) : null
                }
              />
              <div className="flex gap-3 overflow-x-auto px-5 pb-5">
                {PIPELINE.map((s) => {
                  const list = active.filter((a) => a.stage === s);
                  return (
                    <section
                      key={s}
                      aria-label={STAGE_LABEL[s]}
                      className="flex w-44 shrink-0 flex-col gap-2"
                    >
                      <h3 className="flex items-center justify-between text-sm text-muted">
                        {STAGE_LABEL[s]} <span className="tabular">{list.length}</span>
                      </h3>
                      {list.map((a) => (
                        <Link
                          key={a._id}
                          to={`/hiring/applications/${a._id}`}
                          className="flex flex-col gap-0.5 rounded-control border border-line bg-surface p-3 text-sm hover:border-adire/50"
                        >
                          <span className="font-[560]">{a.candidate.name}</span>
                          <span className="text-xs text-muted">
                            {a.candidate.source === 'referral' ? 'Referral · ' : ''}
                            {formatDate(a.updatedAt)}
                          </span>
                        </Link>
                      ))}
                    </section>
                  );
                })}
              </div>
            </Surface>
          ) : (
            <Surface className="p-5">
              <p className="max-w-prose text-muted">
                {r.status === 'draft'
                  ? 'This request is a draft. Send it for approval when it’s ready.'
                  : r.status === 'pending'
                    ? 'Waiting for an approver. You’ll get an email when it’s decided.'
                    : r.status === 'approved'
                      ? 'Approved. HR will post it and candidates will show here.'
                      : r.status === 'rejected'
                        ? `Not approved${r.decision?.note ? `: “${r.decision.note}”` : ''}. Edit it and send it again, or close it.`
                        : 'No candidates.'}
              </p>
            </Surface>
          )}
          {closedApps.length ? (
            <Surface>
              <SurfaceHeader
                title={`Not going ahead (${closedApps.length})`}
                action={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowClosed(!showClosed)}
                  >
                    {showClosed ? 'Hide' : 'Show'}
                  </Button>
                }
              />
              {showClosed ? (
                <ul className="divide-y divide-line">
                  {closedApps.map((a) => (
                    <li
                      key={a._id}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-sm"
                    >
                      <Link
                        to={`/hiring/applications/${a._id}`}
                        className="hover:underline"
                      >
                        {a.candidate.name}
                      </Link>
                      <StageBadge stage={a.stage} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </Surface>
          ) : null}
          {r.description || r.requirements ? (
            <Surface className="flex flex-col gap-4 p-5">
              {r.description ? (
                <div className="flex flex-col gap-1">
                  <h2 className="font-[560]">About the job</h2>
                  <p className="max-w-prose whitespace-pre-line text-sm">
                    {r.description}
                  </p>
                </div>
              ) : null}
              {r.requirements ? (
                <div className="flex flex-col gap-1">
                  <h2 className="font-[560]">What we’re looking for</h2>
                  <p className="max-w-prose whitespace-pre-line text-sm">
                    {r.requirements}
                  </p>
                </div>
              ) : null}
            </Surface>
          ) : null}
        </div>
        <Surface className="h-fit p-5">
          <DetailList
            items={[
              ['Salary (monthly)', salaryRange(r)],
              ['Hiring manager', nameOf(r.hiringManager) || '—'],
              ['Why', r.reason === 'replacement' ? 'Replacing someone' : 'A new role'],
              ['Location', r.location || '—'],
              ['Requested by', r.requestedBy?.name ?? '—'],
              ...(r.decision?.at
                ? ([
                    [
                      r.status === 'rejected' ? 'Sent back by' : 'Approved by',
                      `${r.decision.by?.name ?? ''}, ${formatDate(r.decision.at)}`,
                    ],
                  ] as Array<[string, string]>)
                : []),
              ...(r.postedAt
                ? ([['Posted', formatDate(r.postedAt)]] as Array<[string, string]>)
                : []),
              ['Hired', `${r.hired} of ${r.headcount}`],
            ]}
          />
          {r.justification ? (
            <div className="mt-4 flex flex-col gap-1 text-sm">
              <span className="text-muted">Why we need it</span>
              <p className="whitespace-pre-line">{r.justification}</p>
            </div>
          ) : null}
        </Surface>
      </div>

      <RequisitionDialog open={editing} onOpenChange={setEditing} requisition={r} />
      {adding ? (
        <CandidateDialog
          open
          onOpenChange={setAdding}
          requisitionId={r._id}
          jobTitle={r.title}
        />
      ) : null}
      <Dialog open={deciding !== null} onOpenChange={(o) => !o && setDeciding(null)}>
        <DialogContent
          title={
            deciding === 'approved'
              ? `Approve hiring ${r.headcount} × ${r.title}?`
              : 'Send back this request?'
          }
          description={`Salary ${salaryRange(r)} a month. ${r.requestedBy?.name ?? 'The requester'} gets an email.`}
          footer={
            <>
              <DialogClose asChild>
                <Button>Cancel</Button>
              </DialogClose>
              <Button
                variant={deciding === 'approved' ? 'primary' : 'danger'}
                loading={act.isPending}
                disabled={deciding === 'rejected' && !note.trim()}
                onClick={() => act.mutate({ kind: 'decide', value: deciding })}
              >
                {deciding === 'approved' ? 'Approve' : 'Send back'}
              </Button>
            </>
          }
        >
          <Field
            label={deciding === 'approved' ? 'Note (optional)' : 'What needs to change'}
          >
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </DialogContent>
      </Dialog>
      {confirm ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title={confirm === 'close' ? `Close ${r.title}?` : 'Put this job on hold?'}
          description={
            confirm === 'close'
              ? 'It stops taking applications and leaves the careers page. Candidates stay on record.'
              : 'It stops taking applications until you post it again.'
          }
          confirmLabel={confirm === 'close' ? 'Close job' : 'Put on hold'}
          danger={confirm === 'close'}
          loading={act.isPending}
          onConfirm={() =>
            act.mutate({
              kind: 'status',
              value: confirm === 'close' ? 'closed' : 'on_hold',
            })
          }
        />
      ) : null}
    </>
  );
};
