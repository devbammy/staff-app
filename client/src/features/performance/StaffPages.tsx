import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';
import {
  EmptyState,
  ErrorNote,
  Skeleton,
  Surface,
  SurfaceHeader,
} from '@/components/ui/misc';
import { PageHeader, Tab, Tabs, TabsContent, TabsList } from '@/components/ui/page';
import { Rating } from '@/components/ui/rating';
import { formatDate, formatWorkDate, periodLabel } from '@/lib/format';
import { useSession } from '@/features/auth/session';
import type { Review } from '@/features/staff/ReviewsPage';
import {
  idOf,
  nameOf,
  useMyPerformance,
  usePip,
  useTeamPerformance,
  type Appraisal,
  type ReviewCycle,
} from './hooks';
import {
  GoalList,
  NewPipDialog,
  PipBadge,
  PipDetail,
  RatingText,
  StageBadge,
} from './components';

const cycleOf = (a: Appraisal) =>
  (typeof a.cycle === 'object' ? a.cycle : null) as
    (Partial<ReviewCycle> & { name?: string }) | null;

/** What the person should do next on their own review. */
const nextStep = (a: Appraisal) => {
  if (a.stage === 'self')
    return a.self?.ratings?.length ? 'Finish your self-review' : 'Start your self-review';
  if (a.stage === 'done' && !a.acknowledgedAt) return 'Read your review';
  return 'View';
};

// ======================= my performance =======================

export const MyPerformancePage = () => {
  const q = useMyPerformance();
  const session = useSession();
  const legacy = useQuery({
    queryKey: ['reviews', 'mine'],
    queryFn: async () =>
      (await api.get<{ reviews: Review[] }>('/review/my-reviews')).reviews,
  });
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { reviews, feedbackRequests, goals, pips } = q.data;
  const current = reviews.filter((r) => r.stage !== 'done' || !r.acknowledgedAt);
  const past = reviews.filter((r) => r.stage === 'done' && r.acknowledgedAt);
  const openAsks = feedbackRequests.filter((f) => !f.submittedAt);
  const livePip = pips.find((p) => p.status === 'active' || p.status === 'extended');

  return (
    <>
      <PageHeader
        title="Performance"
        description="Your reviews, goals and feedback colleagues have asked you for."
      />
      <div className="flex flex-col gap-6">
        {current.length ? (
          <Surface>
            <SurfaceHeader title="Current review" />
            <ul className="divide-y divide-line">
              {current.map((r) => {
                const c = cycleOf(r);
                return (
                  <li
                    key={r._id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="flex flex-col gap-1">
                      <span className="font-[560]">{c?.name}</span>
                      <span className="flex flex-wrap items-center gap-2 text-sm text-muted">
                        <StageBadge stage={r.stage} />
                        {r.stage === 'self' && c?.selfDue
                          ? `Due ${formatWorkDate(c.selfDue)}`
                          : null}
                        {r.stage === 'done' ? 'Your results are ready' : null}
                      </span>
                    </div>
                    <Button
                      asChild
                      variant={
                        r.stage === 'self' || r.stage === 'done' ? 'primary' : 'secondary'
                      }
                    >
                      <Link to={`/reviews/${r._id}`}>{nextStep(r)}</Link>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Surface>
        ) : null}

        {openAsks.length ? (
          <Surface>
            <SurfaceHeader title="Feedback asked of you" />
            <ul className="divide-y divide-line">
              {openAsks.map((f) => (
                <li
                  key={f.appraisal}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="flex flex-col">
                    <span className="font-[560]">{f.staff.name}</span>
                    <span className="text-sm text-muted">{f.cycle.name}</span>
                  </div>
                  <Button asChild>
                    <Link to={`/reviews/${f.appraisal}`}>Give feedback</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </Surface>
        ) : null}

        {livePip ? (
          <Surface className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex flex-col gap-1">
              <span className="font-[560]">Improvement plan</span>
              <span className="text-sm text-muted">
                Until {formatWorkDate(livePip.endDate)} with{' '}
                {nameOf(livePip.manager) || 'HR'}
              </span>
            </div>
            <Button asChild>
              <Link to={`/plans/${livePip._id}`}>Open plan</Link>
            </Button>
          </Surface>
        ) : null}

        <Surface aria-labelledby="goals" className="scroll-mt-20">
          <SurfaceHeader id="goals" title="Goals" />
          <GoalList goals={goals} staffId={session.data?.user._id} />
        </Surface>

        <Surface>
          <SurfaceHeader title="Past reviews" />
          {past.length || legacy.data?.length ? (
            <ul className="divide-y divide-line">
              {past.map((r) => (
                <li
                  key={r._id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="flex flex-col gap-1">
                    <Link to={`/reviews/${r._id}`} className="font-[560] hover:underline">
                      {cycleOf(r)?.name}
                    </Link>
                    <span className="text-xs text-muted">
                      Acknowledged {formatDate(r.acknowledgedAt)}
                    </span>
                  </div>
                  {r.calibration?.finalRating ? (
                    <Rating value={r.calibration.finalRating} />
                  ) : null}
                </li>
              ))}
              {legacy.data?.map((r) => (
                <li key={r._id} className="flex flex-col gap-2 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-[560]">{periodLabel(r.period)} check-in</p>
                    <Rating value={r.rating} />
                  </div>
                  {r.comments ? (
                    <p className="max-w-prose whitespace-pre-line">{r.comments}</p>
                  ) : null}
                </li>
              ))}
              {pips
                .filter((p) => p !== livePip)
                .map((p) => (
                  <li
                    key={p._id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <Link to={`/plans/${p._id}`} className="font-[560] hover:underline">
                      Improvement plan, {formatWorkDate(p.startDate)}
                    </Link>
                    <PipBadge status={p.status} />
                  </li>
                ))}
            </ul>
          ) : (
            <EmptyState title="No past reviews">
              Finished reviews stay here for you to look back on.
            </EmptyState>
          )}
        </Surface>
      </div>
    </>
  );
};

// ======================= team performance =======================

export const TeamPerformancePage = () => {
  const q = useTeamPerformance();
  const [person, setPerson] = useState('');
  const [newPip, setNewPip] = useState(false);
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { people, reviews, goals, pips } = q.data;
  const open = reviews.filter((r) => r.stage === 'self' || r.stage === 'manager');
  // Reviews waiting on the manager first, finished ones last
  const order = { manager: 0, self: 1, calibration: 2, done: 3 } as const;
  const sorted = [...reviews].sort((a, b) => order[a.stage] - order[b.stage]);
  const toWrite = open.length;
  const selected = person || people[0]?._id || '';
  const selectedName = people.find((p) => p._id === selected)?.name;

  return (
    <>
      <PageHeader
        title="Team performance"
        description="Write reviews, set goals with your team and run improvement plans."
      />
      <Tabs defaultValue="reviews">
        <TabsList>
          <Tab value="reviews">Reviews{toWrite ? ` (${toWrite})` : ''}</Tab>
          <Tab value="goals">Goals</Tab>
          <Tab value="plans">Improvement plans</Tab>
        </TabsList>

        <TabsContent value="reviews">
          <Surface>
            {reviews.length ? (
              <ul className="divide-y divide-line">
                {sorted.map((r) => {
                  const c = cycleOf(r);
                  const writing = r.stage === 'self' || r.stage === 'manager';
                  return (
                    <li
                      key={r._id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                    >
                      <div className="flex flex-col gap-1">
                        <span className="font-[560]">{nameOf(r.staff)}</span>
                        <span className="flex flex-wrap items-center gap-2 text-sm text-muted">
                          {c?.name}
                          <StageBadge
                            stage={r.stage}
                            label={
                              r.stage === 'self'
                                ? r.self?.submittedAt
                                  ? 'Self-review in'
                                  : 'Waiting for self-review'
                                : r.stage === 'manager'
                                  ? 'Your review is due'
                                  : undefined
                            }
                          />
                          {writing && c?.managerDue
                            ? `Due ${formatWorkDate(c.managerDue)}`
                            : null}
                          {r.calibration?.finalRating ? (
                            <span>
                              Final <RatingText value={r.calibration.finalRating} />
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <Button
                        asChild
                        variant={r.stage === 'manager' ? 'primary' : 'secondary'}
                      >
                        <Link to={`/reviews/${r._id}`}>
                          {writing ? 'Write review' : 'View'}
                        </Link>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState title="No reviews yet">
                When HR launches a review cycle, your team’s reviews appear here.
              </EmptyState>
            )}
          </Surface>
        </TabsContent>

        <TabsContent value="goals">
          {people.length ? (
            <>
              <Field label="Person" className="mb-4 w-64">
                {(p) => (
                  <Select
                    {...p}
                    value={selected}
                    onChange={(e) => setPerson(e.target.value)}
                  >
                    {people.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Surface>
                <GoalList
                  goals={goals.filter((g) => String(g.staff) === selected)}
                  staffId={selected}
                  staffName={selectedName}
                />
              </Surface>
            </>
          ) : (
            <Surface>
              <EmptyState title="No one reports to you yet" />
            </Surface>
          )}
        </TabsContent>

        <TabsContent value="plans">
          <Surface>
            <SurfaceHeader
              title="Improvement plans"
              action={
                people.length ? (
                  <Button size="sm" onClick={() => setNewPip(true)}>
                    <Plus />
                    Start a plan
                  </Button>
                ) : null
              }
            />
            <PipRows pips={pips} />
          </Surface>
          <NewPipDialog open={newPip} onOpenChange={setNewPip} people={people} />
        </TabsContent>
      </Tabs>
    </>
  );
};

export const PipRows = ({ pips }: { pips: Array<import('./hooks').Pip> }) =>
  pips.length ? (
    <ul className="divide-y divide-line">
      {pips.map((p) => (
        <li
          key={p._id}
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
        >
          <div className="flex flex-col gap-1">
            <Link to={`/plans/${p._id}`} className="font-[560] hover:underline">
              {nameOf(p.staff)}
            </Link>
            <span className="text-sm text-muted">
              {formatWorkDate(p.startDate)} to {formatWorkDate(p.endDate)} ·{' '}
              {p.checkIns.length} check-in
              {p.checkIns.length === 1 ? '' : 's'}
            </span>
          </div>
          <PipBadge status={p.status} />
        </li>
      ))}
    </ul>
  ) : (
    <EmptyState title="No improvement plans">
      A plan sets clear objectives for someone who is struggling, with regular check-ins.
    </EmptyState>
  );

// ======================= one plan =======================

export const PipPage = () => {
  const { id = '' } = useParams();
  const q = usePip(id);
  const session = useSession();
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const { pip, canManage } = q.data;
  const mine = idOf(pip.staff) === session.data?.user._id;
  const back = mine
    ? '/staff/reviews'
    : session.data?.isTeamLead && !session.data?.isAdmin
      ? '/staff/team-performance'
      : '/admin/reviews?tab=plans';
  return (
    <>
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
        title={mine ? 'Your improvement plan' : `Improvement plan: ${nameOf(pip.staff)}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <PipBadge status={pip.status} />
            {nameOf(pip.manager) ? `With ${nameOf(pip.manager)}` : null}
          </span>
        }
      />
      <Surface className="p-5">
        <PipDetail pip={pip} canManage={canManage} />
      </Surface>
    </>
  );
};
