import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Select, Textarea } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatDate, formatWorkDate } from '@/lib/format';
import { useSession } from '@/features/auth/session';
import { useDirectory } from '@/features/people/hooks';
import {
  RATING_LABEL,
  useAppraisal,
  usePerfMutation,
  type AppraisalView,
  type Competency,
  type RatingEntry,
} from './hooks';
import {
  EvidencePanel,
  GoalSummaryList,
  RatingInput,
  RatingText,
  StageBadge,
} from './components';

const byKey = (list?: RatingEntry[]) => new Map((list ?? []).map((r) => [r.key, r]));

/** Ratings and comments for every competency, with Save draft / Send. */
const ReviewForm = ({
  competencies,
  initial,
  compare,
  compareLabel,
  withOverall,
  initialOverall,
  initialSummary,
  summaryLabel,
  sendLabel,
  onSave,
  saving,
}: {
  competencies: Competency[];
  initial?: RatingEntry[];
  compare?: RatingEntry[];
  compareLabel?: string;
  withOverall?: boolean;
  initialOverall?: number;
  initialSummary?: string;
  summaryLabel: string;
  sendLabel: string;
  onSave: (body: {
    ratings: RatingEntry[];
    summary: string;
    overall?: number;
    submit: boolean;
  }) => void;
  saving: 'draft' | 'send' | null;
}) => {
  const [ratings, setRatings] = useState(() => byKey(initial));
  const [summary, setSummary] = useState(initialSummary ?? '');
  const [overall, setOverall] = useState<number | undefined>(initialOverall);
  const compareMap = byKey(compare);
  const set = (key: string, patch: Partial<RatingEntry>) =>
    setRatings((m) =>
      new Map(m).set(key, {
        key,
        rating: m.get(key)?.rating ?? 0,
        ...m.get(key),
        ...patch,
      }),
    );
  const list = () =>
    [...ratings.values()]
      .filter((r) => r.rating >= 1)
      .map((r) => ({ ...r, comment: r.comment || null }));
  const complete =
    competencies.every((c) => (ratings.get(c.key)?.rating ?? 0) >= 1) &&
    (!withOverall || overall);

  return (
    <div className="flex flex-col gap-6">
      <ol className="flex flex-col divide-y divide-line">
        {competencies.map((c) => {
          const theirs = compareMap.get(c.key);
          return (
            <li key={c.key} className="flex flex-col gap-3 py-4 first:pt-0">
              <div className="flex flex-col gap-0.5">
                <span className="font-[560]">{c.name}</span>
                {c.description ? (
                  <span className="text-sm text-muted">{c.description}</span>
                ) : null}
              </div>
              <RatingInput
                label={c.name}
                value={ratings.get(c.key)?.rating || undefined}
                onChange={(rating) => set(c.key, { rating })}
              />
              {theirs ? (
                <p className="text-sm text-muted">
                  {compareLabel}: <RatingText value={theirs.rating} />
                  {theirs.comment ? ` · “${theirs.comment}”` : ''}
                </p>
              ) : null}
              <Textarea
                aria-label={`Comment on ${c.name}`}
                rows={2}
                maxLength={1000}
                placeholder="An example helps (optional)"
                value={ratings.get(c.key)?.comment ?? ''}
                onChange={(e) => set(c.key, { comment: e.target.value })}
              />
            </li>
          );
        })}
      </ol>
      <Field label={summaryLabel}>
        {(p) => (
          <Textarea
            {...p}
            rows={4}
            maxLength={4000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        )}
      </Field>
      {withOverall ? (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-[560]">Overall rating</span>
          <RatingInput label="Overall rating" value={overall} onChange={setOverall} />
          <p className="text-sm text-muted">
            HR may adjust this during calibration so ratings are fair across teams.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!complete}
          loading={saving === 'send'}
          onClick={() => onSave({ ratings: list(), summary, overall, submit: true })}
        >
          {sendLabel}
        </Button>
        <Button
          loading={saving === 'draft'}
          onClick={() => onSave({ ratings: list(), summary, overall, submit: false })}
        >
          Save draft
        </Button>
        {!complete ? (
          <span className="self-center text-sm text-muted">Rate every item to send.</span>
        ) : null}
      </div>
    </div>
  );
};

/** Read-only ratings, optionally next to another set. */
const RatingsTable = ({
  competencies,
  columns,
}: {
  competencies: Competency[];
  columns: Array<{ label: string; ratings?: RatingEntry[] }>;
}) => {
  const maps = columns.map((c) => byKey(c.ratings));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-2 pr-4 font-normal">Area</th>
            {columns.map((c) => (
              <th key={c.label} className="py-2 pr-4 font-normal">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {competencies.map((c) => (
            <tr key={c.key} className="align-top">
              <td className="py-3 pr-4 font-[560]">{c.name}</td>
              {maps.map((m, i) => {
                const r = m.get(c.key);
                return (
                  <td key={i} className="py-3 pr-4">
                    <RatingText value={r?.rating} />
                    {r?.comment ? (
                      <p className="mt-1 max-w-sm text-muted">{r.comment}</p>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Prose = ({ title, text }: { title: string; text?: string }) =>
  text ? (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-[560]">{title}</span>
      <p className="max-w-prose whitespace-pre-line">{text}</p>
    </div>
  ) : null;

// ---------- 360 ----------

const PeerRequests = ({ view }: { view: AppraisalView }) => {
  const [picked, setPicked] = useState('');
  const people = useDirectory();
  const a = view.appraisal;
  const ask = usePerfMutation(
    () => api.post(`/performance/appraisals/${a._id}/peers`, { reviewers: [picked] }),
    'Feedback requested',
    () => setPicked(''),
  );
  const asked = new Set((a.peers ?? []).map((p) => p.reviewer));
  const staffId = view.staff._id;
  return (
    <Surface>
      <SurfaceHeader title="Colleague feedback" />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p className="text-sm text-muted">
          Colleagues write what {view.staff.name.split(' ')[0]} does well and could do
          better. They see it without names.
        </p>
        {a.peers?.length ? (
          <ul className="flex flex-col gap-3">
            {a.peers.map((p) => (
              <li key={p._id} className="flex flex-col gap-1">
                <span className="text-sm">
                  <span className="font-[560]">
                    {view.peerNames?.[p.reviewer ?? ''] ?? 'Colleague'}
                  </span>
                  <span className="text-muted">
                    {' '}
                    · {p.submittedAt ? `sent ${formatDate(p.submittedAt)}` : 'waiting'}
                  </span>
                </span>
                {p.submittedAt ? (
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-muted">Does well: </span>
                      {p.strengths}
                    </p>
                    <p>
                      <span className="text-muted">Could improve: </span>
                      {p.improvements}
                    </p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {a.stage !== 'done' && (a.peers?.length ?? 0) < 8 ? (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Ask a colleague" className="w-64">
              {(p) => (
                <Select {...p} value={picked} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">Choose someone</option>
                  {people.data
                    ?.filter((s) => s._id !== staffId && !asked.has(s._id))
                    .map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Button
              disabled={!picked}
              loading={ask.isPending}
              onClick={() => ask.mutate(undefined)}
            >
              Ask for feedback
            </Button>
          </div>
        ) : null}
      </div>
    </Surface>
  );
};

const PeerForm = ({ view }: { view: AppraisalView }) => {
  const [strengths, setStrengths] = useState('');
  const [improvements, setImprovements] = useState('');
  const mine = view.appraisal.peers?.[0];
  const send = usePerfMutation(
    () =>
      api.post(`/performance/appraisals/${view.appraisal._id}/peer-feedback`, {
        strengths,
        improvements,
      }),
    'Feedback sent',
  );
  if (mine?.submittedAt) {
    return (
      <Surface className="p-5">
        <p className="font-[560]">
          Thanks, your feedback was sent on {formatDate(mine.submittedAt)}.
        </p>
        <p className="text-sm text-muted">
          {view.staff.name} sees it without your name once the review is finished.
        </p>
      </Surface>
    );
  }
  return (
    <Surface className="flex flex-col gap-4 p-5">
      <p className="text-sm text-muted">
        Be specific and kind. {view.staff.name.split(' ')[0]} sees your words, but not
        your name.
      </p>
      <Field label="What do they do well?">
        {(p) => (
          <Textarea
            {...p}
            rows={4}
            value={strengths}
            onChange={(e) => setStrengths(e.target.value)}
          />
        )}
      </Field>
      <Field label="What could they do better?">
        {(p) => (
          <Textarea
            {...p}
            rows={4}
            value={improvements}
            onChange={(e) => setImprovements(e.target.value)}
          />
        )}
      </Field>
      <div>
        <Button
          variant="primary"
          disabled={!strengths.trim() || !improvements.trim()}
          loading={send.isPending}
          onClick={() => send.mutate(undefined)}
        >
          Send feedback
        </Button>
      </div>
    </Surface>
  );
};

// ---------- HR calibration ----------

const CalibrateForm = ({ view }: { view: AppraisalView }) => {
  const a = view.appraisal;
  const [rating, setRating] = useState<number | undefined>(
    a.calibration?.finalRating ?? a.managerReview?.overall,
  );
  const [note, setNote] = useState(a.calibration?.note ?? '');
  const save = usePerfMutation(
    () =>
      api.post(`/performance/appraisals/${a._id}/calibrate`, {
        finalRating: rating,
        note: note || null,
      }),
    'Final rating saved',
  );
  return (
    <Surface>
      <SurfaceHeader title="Calibration" />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p className="text-sm text-muted">
          Proposed by the manager: <RatingText value={a.managerReview?.overall} />. Set
          the final rating; the person sees it, not your note, when the cycle closes.
        </p>
        <RatingInput label="Final rating" value={rating} onChange={setRating} />
        <Field label="Calibration note (HR only)">
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        <div>
          <Button
            variant="primary"
            disabled={!rating}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          >
            Save final rating
          </Button>
        </div>
      </div>
    </Surface>
  );
};

// ---------- the person, after it's finished ----------

const Acknowledge = ({ view }: { view: AppraisalView }) => {
  const a = view.appraisal;
  const [comment, setComment] = useState('');
  const ack = usePerfMutation(
    () =>
      api.post(`/performance/appraisals/${a._id}/acknowledge`, {
        comment: comment || null,
      }),
    'Review acknowledged',
  );
  if (a.acknowledgedAt) {
    return (
      <p className="text-sm text-muted">
        You acknowledged this review on {formatDate(a.acknowledgedAt)}.
        {a.employeeComment ? ` Your comment: “${a.employeeComment}”` : ''}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Field
        label="Your comment (optional)"
        hint="Acknowledging means you've read it, not that you agree."
      >
        {(p) => (
          <Textarea
            {...p}
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        )}
      </Field>
      <div>
        <Button
          variant="primary"
          loading={ack.isPending}
          onClick={() => ack.mutate(undefined)}
        >
          Acknowledge review
        </Button>
      </div>
    </div>
  );
};

// ---------- page ----------

export const AppraisalPage = () => {
  const { id = '' } = useParams();
  const q = useAppraisal(id);
  const session = useSession();
  const [saving, setSaving] = useState<'draft' | 'send' | null>(null);
  const saveSelf = usePerfMutation(
    (body: object & { submit: boolean }) =>
      api.put(`/performance/appraisals/${id}/self`, body),
    (b) => (b.submit ? 'Self-review sent to your manager' : 'Draft saved'),
    () => setSaving(null),
  );
  const saveManager = usePerfMutation(
    (body: object & { submit: boolean }) =>
      api.put(`/performance/appraisals/${id}/manager`, body),
    (b) => (b.submit ? 'Review sent for calibration' : 'Draft saved'),
    () => setSaving(null),
  );

  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const view = q.data;
  const { appraisal: a, cycle, role } = view;
  const competencies = cycle.templateSnapshot?.competencies ?? [];
  const isAdminView = session.data?.isAdmin && role === 'hr';
  const back = isAdminView
    ? `/admin/reviews/cycles/${cycle._id}`
    : role === 'manager'
      ? '/staff/team-performance'
      : '/staff/reviews';
  const goals = a.goalsSnapshot ?? view.goals;
  const inputs = a.inputs ?? view.inputs;
  const first = view.staff.name.split(' ')[0];

  const header = (
    <PageHeader
      back={
        <Link
          to={back}
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
        >
          <ChevronLeft className="size-4" />
          Back
        </Link>
      }
      title={role === 'self' ? cycle.name : `${view.staff.name}: ${cycle.name}`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <StageBadge stage={a.stage} />
          <span>
            Covers {formatWorkDate(cycle.periodStart)} to{' '}
            {formatWorkDate(cycle.periodEnd)}
            {view.manager && role !== 'manager' ? ` · Manager: ${view.manager.name}` : ''}
          </span>
        </span>
      }
    />
  );

  if (role === 'peer') {
    return (
      <>
        {header}
        <PeerForm view={view} />
      </>
    );
  }

  const evidence =
    inputs && role !== 'self' ? (
      <Surface>
        <SurfaceHeader title="During this period" />
        <div className="px-5 pb-5">
          <EvidencePanel inputs={inputs} />
        </div>
      </Surface>
    ) : null;
  const goalsBox =
    goals && (cycle.templateSnapshot?.includeGoals ?? true) ? (
      <Surface>
        <SurfaceHeader
          title="Goals"
          action={
            role === 'self' && a.stage === 'self' ? (
              <Link
                to="/staff/reviews#goals"
                className="text-sm text-adire hover:underline"
              >
                Update goals
              </Link>
            ) : null
          }
        />
        <div className="px-5 pb-5">
          <GoalSummaryList goals={goals} />
        </div>
      </Surface>
    ) : null;

  // ----- the person -----
  if (role === 'self') {
    if (a.stage === 'self') {
      return (
        <>
          {header}
          <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <Surface className="p-5">
              <p className="mb-5 max-w-prose text-muted">
                Rate yourself honestly against each area
                {cycle.selfDue ? ` by ${formatWorkDate(cycle.selfDue)}` : ''}. Your
                manager sees this before writing theirs.
              </p>
              <ReviewForm
                competencies={competencies}
                initial={a.self?.ratings}
                initialSummary={a.self?.summary}
                summaryLabel="Looking back, what are you proudest of, and what do you want to work on?"
                sendLabel="Send self-review"
                saving={saving}
                onSave={(b) => {
                  setSaving(b.submit ? 'send' : 'draft');
                  saveSelf.mutate(b);
                }}
              />
            </Surface>
            <div className="flex flex-col gap-6">{goalsBox}</div>
          </div>
        </>
      );
    }
    if (a.stage !== 'done') {
      return (
        <>
          {header}
          <Surface className="flex flex-col gap-5 p-5">
            <p className="text-muted">
              {a.self?.submittedAt
                ? `You sent your self-review on ${formatDate(a.self.submittedAt)}. `
                : ''}
              {a.stage === 'manager'
                ? 'Your manager is writing their review.'
                : 'HR is checking ratings across teams. You’ll see the result when the cycle closes.'}
            </p>
            {a.self?.ratings?.length ? (
              <>
                <RatingsTable
                  competencies={competencies}
                  columns={[{ label: 'You', ratings: a.self.ratings }]}
                />
                <Prose title="Your summary" text={a.self.summary} />
              </>
            ) : null}
          </Surface>
        </>
      );
    }
    return (
      <>
        {header}
        <div className="flex flex-col gap-6">
          <Surface className="flex flex-col gap-2 p-5">
            <span className="text-sm text-muted">Final rating</span>
            <span className="text-3xl font-bold tabular">
              {a.calibration?.finalRating ?? '—'}
              <span className="ml-2 text-base font-normal text-muted">
                {a.calibration?.finalRating
                  ? RATING_LABEL[a.calibration.finalRating]
                  : ''}
              </span>
            </span>
            <Acknowledge view={view} />
          </Surface>
          <Surface className="flex flex-col gap-5 p-5">
            <RatingsTable
              competencies={competencies}
              columns={[
                { label: 'You', ratings: a.self?.ratings },
                {
                  label: a.managerReview?.by?.name ?? 'Manager',
                  ratings: a.managerReview?.ratings,
                },
              ]}
            />
            <Prose title="From your manager" text={a.managerReview?.summary} />
          </Surface>
          {a.peers?.length ? (
            <Surface>
              <SurfaceHeader title="From colleagues" />
              <ul className="flex flex-col divide-y divide-line">
                {a.peers.map((p, i) => (
                  <li key={i} className="grid gap-2 px-5 py-4 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-muted">Does well: </span>
                      {p.strengths}
                    </p>
                    <p>
                      <span className="text-muted">Could improve: </span>
                      {p.improvements}
                    </p>
                  </li>
                ))}
              </ul>
            </Surface>
          ) : null}
          {a.inputs ? (
            <Surface>
              <SurfaceHeader title="During this period" />
              <div className="px-5 pb-5">
                <EvidencePanel inputs={a.inputs} />
              </div>
            </Surface>
          ) : null}
          {goalsBox}
        </div>
      </>
    );
  }

  // ----- manager or HR -----
  const writing = a.stage === 'self' || a.stage === 'manager';
  const selfNote = a.self?.submittedAt
    ? `${first} sent a self-review on ${formatDate(a.self.submittedAt)}.`
    : a.stage === 'self'
      ? `${first} hasn’t sent a self-review yet. You can start yours now.`
      : '';
  return (
    <>
      {header}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          {writing ? (
            <Surface className="p-5">
              {selfNote ? <p className="mb-5 text-muted">{selfNote}</p> : null}
              <ReviewForm
                competencies={competencies}
                initial={a.managerReview?.ratings}
                initialSummary={a.managerReview?.summary}
                initialOverall={a.managerReview?.overall}
                compare={a.self?.submittedAt ? a.self.ratings : undefined}
                compareLabel={`${first}’s rating`}
                withOverall
                summaryLabel={`Summary for ${first}: strengths, growth areas and what's next`}
                sendLabel="Send for calibration"
                saving={saving}
                onSave={(b) => {
                  setSaving(b.submit ? 'send' : 'draft');
                  saveManager.mutate(b);
                }}
              />
            </Surface>
          ) : (
            <Surface className="flex flex-col gap-5 p-5">
              <RatingsTable
                competencies={competencies}
                columns={[
                  { label: first, ratings: a.self?.ratings },
                  {
                    label: a.managerReview?.by?.name ?? 'Manager',
                    ratings: a.managerReview?.ratings,
                  },
                ]}
              />
              <Prose title={`${first}’s summary`} text={a.self?.summary} />
              <Prose title="Manager’s summary" text={a.managerReview?.summary} />
              <p className="text-sm">
                Proposed overall: <RatingText value={a.managerReview?.overall} />
                {a.stage === 'done' || a.calibration?.finalRating ? (
                  <>
                    {' '}
                    · Final: <RatingText value={a.calibration?.finalRating} />
                  </>
                ) : null}
              </p>
              {a.stage === 'calibration' && role === 'manager' ? (
                <p className="text-sm text-muted">With HR for calibration.</p>
              ) : null}
              {a.acknowledgedAt ? (
                <p className="text-sm text-muted">
                  {first} acknowledged on {formatDate(a.acknowledgedAt)}
                  {a.employeeComment ? `: “${a.employeeComment}”` : '.'}
                </p>
              ) : null}
            </Surface>
          )}
          {role === 'hr' && a.stage === 'calibration' ? (
            <CalibrateForm view={view} />
          ) : null}
          {cycle.templateSnapshot?.peerFeedback ? <PeerRequests view={view} /> : null}
        </div>
        <div className="flex flex-col gap-6">
          {evidence}
          {goalsBox}
          {writing && a.self?.summary ? (
            <Surface className="p-5">
              <Prose title={`${first}’s summary`} text={a.self.summary} />
            </Surface>
          ) : null}
        </div>
      </div>
    </>
  );
};
