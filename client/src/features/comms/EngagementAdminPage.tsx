import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Lock, Plus, Trash2 } from 'lucide-react';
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
import { formatDate, formatWorkDate, plural } from '@/lib/format';
import { cn } from '@/lib/cn';
import { usePeopleAndDepartments } from '@/features/hiring/hooks';
import {
  useCommsMutation,
  useFeedbackInbox,
  usePolicyReport,
  useSurveyResults,
  useSurveys,
  type FeedbackRow,
  type PolicyReportRow,
  type QuestionKind,
} from './hooks';

export const EngagementAdminPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'surveys';
  return (
    <>
      <PageHeader
        title="Engagement"
        description="Pulse surveys, anonymous feedback and who has accepted each policy."
      />
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams(v === 'surveys' ? {} : { tab: v }, { replace: true })
        }
      >
        <TabsList>
          <Tab value="surveys">Surveys</Tab>
          <Tab value="feedback">Anonymous feedback</Tab>
          <Tab value="policies">Policies</Tab>
        </TabsList>
        <TabsContent value="surveys">
          <SurveysTab />
        </TabsContent>
        <TabsContent value="feedback">
          <FeedbackTab />
        </TabsContent>
        <TabsContent value="policies">
          <PoliciesTab />
        </TabsContent>
      </Tabs>
    </>
  );
};

// ======================= surveys =======================

const STATUS_TONE = { draft: 'neutral', open: 'ontime', closed: 'adire' } as const;

const SurveysTab = () => {
  const q = useSurveys();
  const [creating, setCreating] = useState(false);
  const act = useCommsMutation(
    ({ id, what }: { id: string; what: 'open' | 'close' }) =>
      api.post(`/engagement/surveys/${id}/${what}`),
    ({ what }) =>
      what === 'open' ? 'Survey open. Everyone invited has been told.' : 'Survey closed',
  );
  return (
    <Surface>
      <SurfaceHeader
        title="Pulse surveys"
        action={
          <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New survey
          </Button>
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
          {q.data.map((s) => (
            <li
              key={s._id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
            >
              <div className="flex flex-col gap-1">
                <span className="flex items-center gap-2 font-[560]">
                  {s.status === 'draft' ? (
                    s.title
                  ) : (
                    <Link
                      to={`/admin/engagement/surveys/${s._id}`}
                      className="hover:underline"
                    >
                      {s.title}
                    </Link>
                  )}
                  {s.anonymous ? (
                    <Lock className="size-3.5 text-muted" aria-label="Anonymous" />
                  ) : null}
                </span>
                <span className="text-sm text-muted">
                  {plural(s.questionCount, 'question')}
                  {s.status !== 'draft' ? ` · ${s.invited} invited` : ''}
                  {s.closesAt ? ` · until ${formatWorkDate(s.closesAt)}` : ''}
                </span>
              </div>
              <span className="flex items-center gap-2">
                <Badge tone={STATUS_TONE[s.status]}>
                  {{ draft: 'Draft', open: 'Open', closed: 'Closed' }[s.status]}
                </Badge>
                {s.status === 'draft' ? (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={act.isPending && act.variables?.id === s._id}
                    onClick={() => act.mutate({ id: s._id, what: 'open' })}
                  >
                    Open it
                  </Button>
                ) : null}
                {s.status === 'open' ? (
                  <Button
                    size="sm"
                    onClick={() => act.mutate({ id: s._id, what: 'close' })}
                  >
                    Close
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No surveys yet">
          A pulse survey is a few quick questions to see how people are doing.
        </EmptyState>
      )}
      {creating ? <SurveyDialog onClose={() => setCreating(false)} /> : null}
    </Surface>
  );
};

const KIND_LABEL: Record<QuestionKind, string> = {
  scale: 'Agree / disagree (1–5)',
  enps: 'How likely to recommend (0–10)',
  choice: 'Pick one',
  text: 'Comment',
};
const STARTER = [
  {
    kind: 'scale' as QuestionKind,
    text: 'I have what I need to do my job well',
    options: '',
  },
  { kind: 'scale' as QuestionKind, text: 'I feel recognised for good work', options: '' },
  {
    kind: 'enps' as QuestionKind,
    text: 'How likely are you to recommend StarTech One as a place to work?',
    options: '',
  },
  { kind: 'text' as QuestionKind, text: 'One thing we should change', options: '' },
];

const SurveyDialog = ({ onClose }: { onClose: () => void }) => {
  const { departments } = usePeopleAndDepartments();
  const [f, setF] = useState({
    title: '',
    intro: '',
    anonymous: true,
    audience: 'all' as 'all' | 'departments',
    departments: [] as string[],
    closesAt: '',
  });
  const [questions, setQuestions] = useState(STARTER.map((x) => ({ ...x })));
  const save = useCommsMutation(
    () =>
      api.post('/engagement/surveys', {
        ...f,
        closesAt: f.closesAt || null,
        questions: questions
          .filter((x) => x.text.trim())
          .map((x) => ({
            kind: x.kind,
            text: x.text,
            options:
              x.kind === 'choice'
                ? x.options
                    .split(',')
                    .map((o) => o.trim())
                    .filter(Boolean)
                : undefined,
            required: x.kind !== 'text',
          })),
      }),
    'Saved as a draft. Open it when you’re ready.',
    onClose,
  );
  const setQ = (i: number, patch: Partial<(typeof questions)[number]>) =>
    setQuestions(questions.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="New pulse survey"
        description="Saved as a draft. Nothing is sent until you open it."
        className="sm:w-[min(44rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!f.title.trim() || !questions.some((x) => x.text.trim())}
              loading={save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              Save draft
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Title">
            {(p) => (
              <Input
                {...p}
                value={f.title}
                placeholder="For example: December pulse"
                onChange={(e) => setF({ ...f, title: e.target.value })}
              />
            )}
          </Field>
          <Field label="Note to people (optional)">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={f.intro}
                onChange={(e) => setF({ ...f, intro: e.target.value })}
              />
            )}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Who">
              {(p) => (
                <Select
                  {...p}
                  value={f.audience}
                  onChange={(e) =>
                    setF({ ...f, audience: e.target.value as 'all' | 'departments' })
                  }
                >
                  <option value="all">Everyone</option>
                  <option value="departments">Chosen departments</option>
                </Select>
              )}
            </Field>
            <Field label="Closes (optional)">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.closesAt}
                  onChange={(e) => setF({ ...f, closesAt: e.target.value })}
                />
              )}
            </Field>
          </div>
          {f.audience === 'departments' ? (
            <fieldset className="flex flex-wrap gap-2">
              <legend className="sr-only">Departments</legend>
              {departments.map((d) => (
                <label
                  key={d._id}
                  className="flex items-center gap-2 rounded-control border border-line px-3 py-1.5 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={f.departments.includes(d._id)}
                    onChange={() =>
                      setF({
                        ...f,
                        departments: f.departments.includes(d._id)
                          ? f.departments.filter((x) => x !== d._id)
                          : [...f.departments, d._id],
                      })
                    }
                  />
                  {d.name}
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={f.anonymous}
              onChange={(e) => setF({ ...f, anonymous: e.target.checked })}
            />
            <span>
              Anonymous
              <span className="block text-muted">
                Answers aren’t linked to people, and results show only when enough people
                answer.
              </span>
            </span>
          </label>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-[560]">Questions</legend>
            {questions.map((x, i) => (
              <div
                key={i}
                className="flex flex-col gap-2 rounded-control border border-line p-3"
              >
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <Input
                    aria-label={`Question ${i + 1}`}
                    value={x.text}
                    onChange={(e) => setQ(i, { text: e.target.value })}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove question ${i + 1}`}
                    onClick={() => setQuestions(questions.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select
                    aria-label={`Question ${i + 1} type`}
                    value={x.kind}
                    onChange={(e) => setQ(i, { kind: e.target.value as QuestionKind })}
                  >
                    {Object.entries(KIND_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                  {x.kind === 'choice' ? (
                    <Input
                      aria-label={`Question ${i + 1} choices`}
                      placeholder="Choices, separated by commas"
                      value={x.options}
                      onChange={(e) => setQ(i, { options: e.target.value })}
                    />
                  ) : null}
                </div>
              </div>
            ))}
            {questions.length < 20 ? (
              <div>
                <Button
                  size="sm"
                  onClick={() =>
                    setQuestions([...questions, { kind: 'scale', text: '', options: '' }])
                  }
                >
                  <Plus />
                  Add a question
                </Button>
              </div>
            ) : null}
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Results, with the minimum group size applied by the server. */
export const SurveyResultsPage = () => {
  const { id = '' } = useParams();
  const q = useSurveyResults(id);
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  const rate = r.invited ? Math.round((r.responses / r.invited) * 100) : 0;
  return (
    <>
      <PageHeader
        back={
          <Link
            to="/admin/engagement"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Engagement
          </Link>
        }
        title={r.survey.title}
        description={`${r.responses} of ${r.invited} answered (${rate}%)${r.survey.anonymous ? ' · Anonymous' : ''}`}
      />
      {r.hidden ? (
        <Surface className="p-5">
          <p className="max-w-prose">
            Results appear once at least {r.minimum} people have answered, so no one can
            be identified. {r.responses} so far.
          </p>
        </Surface>
      ) : (
        <div className="flex flex-col gap-6">
          {r.questions!.map((x, i) => (
            <Surface key={x.key} className="flex flex-col gap-3 p-5">
              <h2 className="font-[560]">
                {i + 1}. {x.text}
              </h2>
              {x.kind === 'text' ? (
                x.comments!.length ? (
                  <ul className="flex flex-col gap-2">
                    {x.comments!.map((c, j) => (
                      <li
                        key={j}
                        className="rounded-control bg-surface-2 px-3 py-2 text-sm"
                      >
                        {c}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">No comments.</p>
                )
              ) : (
                <>
                  <p className="text-sm">
                    {x.kind === 'enps' ? (
                      <>
                        <span className="text-2xl font-bold tabular">
                          {x.enps! > 0 ? `+${x.enps}` : x.enps}
                        </span>{' '}
                        <span className="text-muted">
                          employee net promoter score (−100 to +100)
                        </span>
                      </>
                    ) : x.kind === 'scale' ? (
                      <>
                        <span className="text-2xl font-bold tabular">
                          {x.average ?? '—'}
                        </span>{' '}
                        <span className="text-muted">average out of 5</span>
                      </>
                    ) : null}
                  </p>
                  <Bars counts={x.counts!} total={x.answered} />
                </>
              )}
            </Surface>
          ))}
          {r.departments?.length ? (
            <Surface>
              <SurfaceHeader title="By department" />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-line text-left text-muted">
                      <th className="px-5 py-2 font-normal">Department</th>
                      <th className="px-3 py-2 font-normal">Answers</th>
                      {r
                        .questions!.filter((x) => x.kind === 'scale' || x.kind === 'enps')
                        .map((x) => (
                          <th
                            key={x.key}
                            className="px-3 py-2 font-normal"
                            title={x.text}
                          >
                            Q{r.questions!.indexOf(x) + 1}
                            <span className="sr-only">: {x.text}</span>
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {r.departments.map((d) => (
                      <tr key={d.name}>
                        <td className="px-5 py-2.5">{d.name}</td>
                        <td className="px-3 py-2.5 tabular">{d.responses}</td>
                        {d.hidden ? (
                          <td className="px-3 py-2.5 text-muted" colSpan={99}>
                            Too few answers to show
                          </td>
                        ) : (
                          d.averages.map((a) => (
                            <td key={a.key} className="px-3 py-2.5 tabular">
                              {a.average ?? '—'}
                            </td>
                          ))
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Surface>
          ) : null}
        </div>
      )}
    </>
  );
};

const Bars = ({
  counts,
  total,
}: {
  counts: Array<{ value: number | string; count: number }>;
  total: number;
}) => {
  const max = Math.max(1, ...counts.map((c) => c.count));
  return (
    <table className="w-full max-w-xl text-sm">
      <caption className="sr-only">Answers by value</caption>
      <tbody>
        {counts.map((c) => (
          <tr key={String(c.value)}>
            <th scope="row" className="w-28 py-1 pr-3 text-left font-normal tabular">
              {c.value}
            </th>
            <td className="py-1">
              <div className="flex items-center gap-2">
                {/* The bar has its own track so the label never wraps */}
                <div className="flex-1">
                  <div
                    className="h-2 rounded-full bg-adire"
                    style={{
                      width: `${(c.count / max) * 100}%`,
                      minWidth: c.count ? 4 : 0,
                    }}
                  />
                </div>
                <span className="w-16 shrink-0 whitespace-nowrap text-xs tabular text-muted">
                  {c.count}
                  {total ? ` (${Math.round((c.count / total) * 100)}%)` : ''}
                </span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

// ======================= feedback =======================

const TOPIC_LABEL: Record<string, string> = {
  idea: 'Idea',
  concern: 'Concern',
  praise: 'Praise',
  other: 'Other',
};

const FeedbackTab = () => {
  const [status, setStatus] = useState('active');
  const q = useFeedbackInbox(status);
  const [open, setOpen] = useState<FeedbackRow | null>(null);
  return (
    <Surface>
      <SurfaceHeader
        title="Anonymous feedback"
        action={
          <Select
            aria-label="Show"
            className="h-8 w-40 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="active">Not closed</option>
            <option value="closed">Closed</option>
            <option value="all">All</option>
          </Select>
        }
      />
      <p className="px-5 pb-3 text-sm text-muted">
        No names are stored. People follow up with a private code, so your replies reach
        them anonymously.
      </p>
      {q.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length ? (
        <ul className="divide-y divide-line">
          {q.data.map((f) => (
            <li key={f._id}>
              <button
                type="button"
                onClick={() => setOpen(f)}
                className="flex w-full flex-col gap-1 px-5 py-4 text-left hover:bg-surface-2"
              >
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge
                    tone={
                      f.topic === 'concern'
                        ? 'late'
                        : f.topic === 'praise'
                          ? 'ontime'
                          : 'adire'
                    }
                  >
                    {TOPIC_LABEL[f.topic]}
                  </Badge>
                  {f.status === 'new' ? <Badge tone="absent">New</Badge> : null}
                  <span className="text-muted">{formatWorkDate(f.day)}</span>
                  {f.replies.length ? (
                    <span className="text-muted">
                      · {plural(f.replies.length, 'reply', 'replies')}
                    </span>
                  ) : null}
                </span>
                <span className="line-clamp-2">{f.message}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Nothing here" />
      )}
      {open ? <FeedbackDialog item={open} onClose={() => setOpen(null)} /> : null}
    </Surface>
  );
};

const FeedbackDialog = ({
  item,
  onClose,
}: {
  item: FeedbackRow;
  onClose: () => void;
}) => {
  const [message, setMessage] = useState('');
  const reply = useCommsMutation(
    (close: boolean) =>
      api.post(`/engagement/feedback/${item._id}/reply`, { message, close }),
    (close) => (close ? 'Closed' : message ? 'Reply sent' : 'Marked as read'),
    onClose,
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${TOPIC_LABEL[item.topic]}, ${formatWorkDate(item.day)}`}
        description="The sender sees your reply when they check with their code."
        footer={
          <>
            {item.status !== 'closed' ? (
              <Button
                onClick={() => reply.mutate(true)}
                loading={reply.isPending && reply.variables === true}
              >
                {message ? 'Reply and close' : 'Close'}
              </Button>
            ) : null}
            <Button
              variant="primary"
              disabled={!message.trim() || item.status === 'closed'}
              loading={reply.isPending && reply.variables === false}
              onClick={() => reply.mutate(false)}
            >
              Send reply
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="rounded-surface bg-surface-2 px-3.5 py-2.5 text-sm whitespace-pre-line">
            {item.message}
          </div>
          {item.replies.map((r, i) => (
            <div
              key={i}
              className={cn(
                'rounded-surface px-3.5 py-2.5 text-sm',
                r.from === 'hr' ? 'bg-adire-soft/50' : 'bg-surface-2',
              )}
            >
              <span className="block text-xs text-muted">
                {r.from === 'hr' ? (r.by ?? 'HR') : 'Sender'}, {formatWorkDate(r.day)}
              </span>
              <p className="whitespace-pre-line">{r.message}</p>
            </div>
          ))}
          {item.status !== 'closed' ? (
            <Field label="Your reply">
              {(p) => (
                <Textarea
                  {...p}
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              )}
            </Field>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ======================= policies =======================

const PoliciesTab = () => {
  const q = usePolicyReport();
  const [uploading, setUploading] = useState<PolicyReportRow | 'new' | null>(null);
  const [archiving, setArchiving] = useState<PolicyReportRow | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const remind = useCommsMutation(
    (id: string) => api.post<{ people: number }>(`/policies/${id}/remind`),
    (_v, r) => `Reminder sent to ${plural(r.people, 'person', 'people')}`,
  );
  const archive = useCommsMutation(
    (id: string) => api.post(`/policies/${id}/archive`),
    'Policy archived',
    () => setArchiving(null),
  );
  return (
    <Surface>
      <SurfaceHeader
        title="Policies"
        action={
          <Button size="sm" onClick={() => setUploading('new')}>
            <Plus />
            Add a policy
          </Button>
        }
      />
      {q.isPending ? (
        <div className="p-5">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.map((p) => {
            const rate = p.total ? Math.round((p.acknowledged / p.total) * 100) : 0;
            return (
              <li key={p._id} className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-[560]">
                      {p.title}{' '}
                      <span className="text-xs font-normal text-muted">
                        Version {p.version}, {formatDate(p.publishedAt)}
                      </span>
                    </span>
                    {p.requiresAck ? (
                      <span className="text-sm text-muted">
                        {p.acknowledged} of {p.total} accepted ({rate}%)
                      </span>
                    ) : (
                      <span className="text-sm text-muted">
                        For information; no acceptance needed
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {p.requiresAck && p.waiting.length ? (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-expanded={expanded === p._id}
                          onClick={() => setExpanded(expanded === p._id ? null : p._id)}
                        >
                          {expanded === p._id ? 'Hide' : 'Who hasn’t'}
                        </Button>
                        <Button
                          size="sm"
                          loading={remind.isPending && remind.variables === p._id}
                          onClick={() => remind.mutate(p._id)}
                        >
                          Remind them
                        </Button>
                      </>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setUploading(p)}>
                      New version
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted"
                      onClick={() => setArchiving(p)}
                    >
                      Archive
                    </Button>
                  </div>
                </div>
                {p.requiresAck ? (
                  <div
                    role="progressbar"
                    aria-label={`${p.title} accepted`}
                    aria-valuenow={rate}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2 overflow-hidden rounded-full bg-ink/10"
                  >
                    <div
                      className="h-full rounded-full bg-ontime"
                      style={{ width: `${rate}%` }}
                    />
                  </div>
                ) : null}
                {expanded === p._id ? (
                  <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    {p.waiting.map((w) => (
                      <li key={w._id}>
                        {w.name}
                        {w.department ? (
                          <span className="text-muted"> · {w.department}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {uploading ? (
        <PolicyDialog
          policy={uploading === 'new' ? null : uploading}
          onClose={() => setUploading(null)}
        />
      ) : null}
      {archiving ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setArchiving(null)}
          title={`Archive ${archiving.title}?`}
          description="It disappears from the Policies page. Acceptances stay on record."
          confirmLabel="Archive"
          danger
          loading={archive.isPending}
          onConfirm={() => archive.mutate(archiving._id)}
        />
      ) : null}
    </Surface>
  );
};

const PolicyDialog = ({
  policy,
  onClose,
}: {
  policy: PolicyReportRow | null;
  onClose: () => void;
}) => {
  const [title, setTitle] = useState(policy?.title ?? '');
  const [summary, setSummary] = useState('');
  const [note, setNote] = useState('');
  const [requiresAck, setRequiresAck] = useState(policy?.requiresAck ?? true);
  const [file, setFile] = useState<File | null>(null);
  const save = useCommsMutation(
    () => {
      const body = new FormData();
      body.append('title', title);
      if (summary) body.append('summary', summary);
      if (note) body.append('versionNote', note);
      body.append('requiresAck', String(requiresAck));
      if (file) body.append('file', file);
      return policy
        ? api.post(`/policies/${policy._id}/versions`, body)
        : api.post('/policies', body);
    },
    policy
      ? 'New version published. Everyone has been asked to accept it.'
      : 'Policy published',
    onClose,
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={policy ? `New version of ${policy.title}` : 'Add a policy'}
        description={
          policy
            ? `This becomes version ${policy.version + 1}. Everyone accepts it again.`
            : 'Everyone is told about it.'
        }
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabled={!title.trim() || !file}
              loading={save.isPending}
              onClick={() => save.mutate(undefined)}
            >
              Publish
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Title">
            {(p) => (
              <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} />
            )}
          </Field>
          {!policy ? (
            <Field label="Summary (optional)">
              {(p) => (
                <Textarea
                  {...p}
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                />
              )}
            </Field>
          ) : (
            <Field label="What changed">
              {(p) => (
                <Textarea
                  {...p}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
          )}
          <Field label="Document (PDF)">
            {(p) => (
              <Input
                {...p}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            )}
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={requiresAck}
              onChange={(e) => setRequiresAck(e.target.checked)}
            />
            Everyone must read and accept it
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
};
