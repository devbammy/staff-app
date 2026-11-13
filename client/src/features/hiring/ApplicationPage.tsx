import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, Download, FileText, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
} from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { DetailList, PageHeader } from '@/components/ui/page';
import { formatDate, formatNaira, formatWhen, formatWorkDate } from '@/lib/format';
import { downloadBlob } from '@/features/admin/hooks';
import { useSession } from '@/features/auth/session';
import {
  RECOMMENDATION_LABEL,
  SOURCE_LABEL,
  STAGE_LABEL,
  TYPE_LABEL,
  nameOf,
  useApplication,
  useHiringMutation,
  type ApplicationDetail,
  type Interview,
  type Offer,
  type Scorecard,
  type Stage,
} from './hooks';
import { HireDialog, InterviewDialog, OfferDialog } from './dialogs';
import { StageBadge } from './HiringPages';

const CRITERIA = ['Skills for the role', 'Problem solving', 'Communication', 'Team fit'];
const REC_TONE = {
  strong_yes: 'ontime',
  yes: 'ontime',
  no: 'absent',
  strong_no: 'absent',
} as const;

// ---------- scorecards ----------

const ScorecardForm = ({ interview }: { interview: Interview }) => {
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [rec, setRec] = useState<Scorecard['recommendation'] | ''>('');
  const [notes, setNotes] = useState('');
  const send = useHiringMutation(
    () =>
      api.post(`/recruitment/interviews/${interview._id}/scorecard`, {
        ratings: CRITERIA.map((criterion) => ({ criterion, rating: ratings[criterion] })),
        recommendation: rec,
        notes: notes || null,
      }),
    'Scorecard sent',
  );
  const ready = CRITERIA.every((c) => ratings[c]) && rec;
  return (
    <div className="flex flex-col gap-4 rounded-control border border-adire/30 bg-adire-soft/30 p-4">
      <p className="text-sm">
        <span className="font-[560]">Your scorecard.</span> Score on your own: you’ll see
        the others’ after you send yours.
      </p>
      {CRITERIA.map((c) => (
        <div key={c} className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">{c}</span>
          <div role="radiogroup" aria-label={c} className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={ratings[c] === n}
                aria-label={`${c}: ${n} of 5`}
                onClick={() => setRatings({ ...ratings, [c]: n })}
                className={`size-8 rounded-control border text-sm tabular ${
                  ratings[c] && n <= ratings[c]
                    ? 'border-adire bg-adire text-on-adire'
                    : 'border-line bg-surface text-muted'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-[560]">Your recommendation</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(RECOMMENDATION_LABEL) as Array<Scorecard['recommendation']>).map(
            (r) => (
              <label
                key={r}
                className={`flex cursor-pointer items-center gap-2 rounded-control border px-3 py-1.5 text-sm ${rec === r ? 'border-adire' : 'border-line'}`}
              >
                <input
                  type="radio"
                  name={`rec-${interview._id}`}
                  checked={rec === r}
                  onChange={() => setRec(r)}
                />
                {RECOMMENDATION_LABEL[r]}
              </label>
            ),
          )}
        </div>
      </fieldset>
      <Field label="Notes">
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            value={notes}
            placeholder="Evidence for your scores"
            onChange={(e) => setNotes(e.target.value)}
          />
        )}
      </Field>
      <div>
        <Button
          variant="primary"
          disabled={!ready}
          loading={send.isPending}
          onClick={() => send.mutate(undefined)}
        >
          Send scorecard
        </Button>
      </div>
    </div>
  );
};

const ScorecardView = ({ s }: { s: Scorecard }) => (
  <div className="flex flex-col gap-2 rounded-control border border-line p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-[560]">{s.interviewerName ?? 'Interviewer'}</span>
      <Badge tone={REC_TONE[s.recommendation]}>
        {RECOMMENDATION_LABEL[s.recommendation]}
      </Badge>
    </div>
    <ul className="grid gap-1 sm:grid-cols-2">
      {s.ratings.map((r) => (
        <li key={r.criterion} className="flex justify-between gap-2 text-muted">
          {r.criterion} <span className="tabular text-ink">{r.rating}/5</span>
        </li>
      ))}
    </ul>
    {s.notes ? <p className="whitespace-pre-line">{s.notes}</p> : null}
  </div>
);

const InterviewCard = ({
  i,
  me,
  canRun,
}: {
  i: Interview;
  me?: string;
  canRun: boolean;
}) => {
  const mine = i.interviewers.some((x) => x._id === me);
  const sent = i.scorecards.some((s) => s.interviewer === me);
  const [cancelling, setCancelling] = useState(false);
  const cancel = useHiringMutation(
    () => api.post(`/recruitment/interviews/${i._id}/cancel`),
    'Interview cancelled',
    () => setCancelling(false),
  );
  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="font-[560]">{i.title}</span>
          <span className="text-sm text-muted">
            {formatWhen(i.scheduledAt)} · {i.durationMinutes} min ·{' '}
            {i.mode === 'video' ? 'Video' : i.mode === 'phone' ? 'Phone' : 'In person'}
            {i.location ? ` · ${i.location}` : ''}
          </span>
          <span className="text-sm text-muted">
            With {i.interviewers.map((x) => x.name).join(', ')}
          </span>
        </div>
        <span className="flex items-center gap-2">
          <Badge
            tone={
              i.status === 'completed'
                ? 'ontime'
                : i.status === 'cancelled'
                  ? 'neutral'
                  : 'adire'
            }
          >
            {i.status === 'completed'
              ? 'Scored'
              : i.status === 'cancelled'
                ? 'Cancelled'
                : 'Scheduled'}
          </Badge>
          {canRun && i.status === 'scheduled' ? (
            <Button size="sm" variant="ghost" onClick={() => setCancelling(true)}>
              Cancel
            </Button>
          ) : null}
        </span>
      </div>
      {mine && !sent && i.status !== 'cancelled' ? <ScorecardForm interview={i} /> : null}
      {i.scorecards.length ? (
        <div className="grid gap-2 md:grid-cols-2">
          {i.scorecards.map((s) => (
            <ScorecardView key={s.interviewer} s={s} />
          ))}
        </div>
      ) : null}
      {i.hiddenScorecards ? (
        <p className="text-sm text-muted">
          {i.hiddenScorecards} other scorecard{i.hiddenScorecards === 1 ? '' : 's'} sent.
          You’ll see {i.hiddenScorecards === 1 ? 'it' : 'them'} after you send yours.
        </p>
      ) : null}
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this interview?"
        description="Let the candidate and interviewers know; no email is sent for a cancellation."
        confirmLabel="Cancel interview"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(undefined)}
      />
    </li>
  );
};

// ---------- offers ----------

const OFFER_TONE = {
  draft: 'neutral',
  sent: 'late',
  accepted: 'ontime',
  declined: 'absent',
  withdrawn: 'neutral',
} as const;
const OFFER_LABEL = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
} as const;

const OfferCard = ({ offer, view }: { offer: Offer; view: ApplicationDetail }) => {
  const [editing, setEditing] = useState(false);
  const [hiring, setHiring] = useState(false);
  const [responding, setResponding] = useState<
    null | 'accepted' | 'declined' | 'withdrawn'
  >(null);
  const [note, setNote] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const send = useHiringMutation(
    () => api.post(`/recruitment/offers/${offer._id}/send`),
    `Offer emailed to ${view.candidate.email}`,
    () => setConfirmSend(false),
  );
  const respond = useHiringMutation(
    () =>
      api.post(`/recruitment/offers/${offer._id}/respond`, {
        response: responding,
        note: note || null,
      }),
    () =>
      responding === 'accepted'
        ? 'Accepted. You can hire them now.'
        : responding === 'declined'
          ? 'Recorded as declined'
          : 'Offer withdrawn',
    () => {
      setResponding(null);
      setNote('');
    },
  );
  const letter = async () => {
    try {
      downloadBlob(
        await api.blob(`/recruitment/offers/${offer._id}/letter`),
        `Offer - ${view.candidate.name}.pdf`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const manage = view.canManage;
  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="font-[560]">
            {offer.jobTitle}, {formatNaira(offer.salary)} a month
          </span>
          <span className="text-sm text-muted">
            {TYPE_LABEL[offer.employmentType]} · starts {formatWorkDate(offer.startDate)}
            {offer.probationMonths ? ` · ${offer.probationMonths} months’ probation` : ''}
            {offer.expiresAt ? ` · reply by ${formatWorkDate(offer.expiresAt)}` : ''}
          </span>
          {offer.responseNote ? (
            <span className="text-sm text-muted">“{offer.responseNote}”</span>
          ) : null}
        </div>
        <Badge tone={OFFER_TONE[offer.status]}>{OFFER_LABEL[offer.status]}</Badge>
      </div>
      {manage ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={letter}>
            <Download />
            Letter (PDF)
          </Button>
          {offer.status === 'draft' ? (
            <>
              <Button size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button size="sm" variant="primary" onClick={() => setConfirmSend(true)}>
                Send to {view.candidate.name.split(' ')[0]}
              </Button>
            </>
          ) : null}
          {offer.status === 'sent' ? (
            <>
              <Button
                size="sm"
                variant="primary"
                onClick={() => setResponding('accepted')}
              >
                They accepted
              </Button>
              <Button size="sm" onClick={() => setResponding('declined')}>
                They declined
              </Button>
            </>
          ) : null}
          {['draft', 'sent'].includes(offer.status) ? (
            <Button size="sm" variant="ghost" onClick={() => setResponding('withdrawn')}>
              Withdraw
            </Button>
          ) : null}
          {offer.status === 'accepted' && !offer.hiredStaff ? (
            <Button size="sm" variant="primary" onClick={() => setHiring(true)}>
              Hire {view.candidate.name.split(' ')[0]}
            </Button>
          ) : null}
          {offer.hiredStaff ? (
            <Button asChild size="sm" variant="ghost">
              <Link to={`/admin/staff/${offer.hiredStaff}`}>Open their staff record</Link>
            </Button>
          ) : null}
        </div>
      ) : null}
      <OfferDialog
        open={editing}
        onOpenChange={setEditing}
        applicationId={view.application._id}
        requisition={view.requisition}
        offer={offer}
      />
      {hiring ? (
        <HireDialog
          open
          onOpenChange={setHiring}
          offer={offer}
          candidateName={view.candidate.name}
        />
      ) : null}
      <ConfirmDialog
        open={confirmSend}
        onOpenChange={setConfirmSend}
        title={`Send the offer to ${view.candidate.name}?`}
        description={`The letter is emailed to ${view.candidate.email}. You can’t edit it after sending; withdraw and make a new one instead.`}
        confirmLabel="Send offer"
        loading={send.isPending}
        onConfirm={() => send.mutate(undefined)}
      />
      <Dialog open={responding !== null} onOpenChange={(o) => !o && setResponding(null)}>
        <DialogContent
          title={
            responding === 'accepted'
              ? 'Record that they accepted'
              : responding === 'declined'
                ? 'Record that they declined'
                : 'Withdraw this offer?'
          }
          footer={
            <>
              <DialogClose asChild>
                <Button>Cancel</Button>
              </DialogClose>
              <Button
                variant={responding === 'withdrawn' ? 'danger' : 'primary'}
                loading={respond.isPending}
                onClick={() => respond.mutate(undefined)}
              >
                {responding === 'accepted'
                  ? 'Record acceptance'
                  : responding === 'declined'
                    ? 'Record decline'
                    : 'Withdraw offer'}
              </Button>
            </>
          }
        >
          <Field label="Note (optional)">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </DialogContent>
      </Dialog>
    </li>
  );
};

// ---------- page ----------

export const ApplicationPage = () => {
  const { id = '' } = useParams();
  const q = useApplication(id);
  const me = useSession().data?.user._id;
  const [scheduling, setScheduling] = useState(false);
  const [offering, setOffering] = useState(false);
  const [stage, setStage] = useState<Stage | ''>('');
  const [stageNote, setStageNote] = useState('');
  const [note, setNote] = useState('');
  const move = useHiringMutation(
    () =>
      api.post(`/recruitment/applications/${id}/stage`, {
        stage,
        note: stageNote || null,
      }),
    () => `Moved to ${STAGE_LABEL[stage as Stage]}`,
    () => {
      setStage('');
      setStageNote('');
    },
  );
  const addNote = useHiringMutation(
    () => api.post(`/recruitment/applications/${id}/notes`, { text: note }),
    'Note added',
    () => setNote(''),
  );
  const openCv = async () => {
    try {
      const { url } = await api.get<{ url: string }>(
        `/recruitment/applications/${id}/cv`,
      );
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const view = q.data;
  const { application: a, candidate: c, requisition: r, canRun, canManage } = view;
  const closed = ['hired', 'rejected', 'withdrawn'].includes(a.stage);
  const liveOffer = view.offers.some((o) =>
    ['draft', 'sent', 'accepted'].includes(o.status),
  );
  const moves: Stage[] = (
    ['applied', 'screening', 'interview', 'rejected', 'withdrawn'] as Stage[]
  ).filter((s) => s !== a.stage);

  return (
    <>
      <PageHeader
        back={
          <Link
            to={canRun ? `/hiring/jobs/${r._id}` : '/hiring?tab=interviews'}
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            {canRun ? r.title : 'My interviews'}
          </Link>
        }
        title={c.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StageBadge stage={a.stage} />
            {r.title} · {nameOf(r.department)}
          </span>
        }
        actions={
          canRun && !closed ? (
            <>
              <Button onClick={() => setScheduling(true)}>Schedule interview</Button>
              {canManage && !liveOffer ? (
                <Button variant="primary" onClick={() => setOffering(true)}>
                  Make an offer
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Surface>
            <SurfaceHeader title="Interviews" />
            {view.interviews.length ? (
              <ul className="divide-y divide-line">
                {view.interviews.map((i) => (
                  <InterviewCard key={i._id} i={i} me={me} canRun={canRun} />
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-5 text-sm text-muted">No interviews yet.</p>
            )}
          </Surface>
          {canManage || view.offers.length ? (
            <Surface>
              <SurfaceHeader
                title="Offers"
                action={
                  canManage && !closed && !liveOffer ? (
                    <Button size="sm" onClick={() => setOffering(true)}>
                      <Plus />
                      Make an offer
                    </Button>
                  ) : null
                }
              />
              {view.offers.length ? (
                <ul className="divide-y divide-line">
                  {view.offers.map((o) => (
                    <OfferCard key={o._id} offer={o} view={view} />
                  ))}
                </ul>
              ) : (
                <p className="px-5 pb-5 text-sm text-muted">No offer yet.</p>
              )}
            </Surface>
          ) : null}
          {canRun ? (
            <Surface>
              <SurfaceHeader title="Notes" />
              <div className="flex flex-col gap-4 px-5 pb-5">
                {a.notes?.length ? (
                  <ul className="flex flex-col gap-3">
                    {a.notes.map((n) => (
                      <li key={n._id} className="flex flex-col gap-0.5 text-sm">
                        <span className="text-xs text-muted">
                          {n.by?.name} · {formatWhen(n.at)}
                        </span>
                        <p className="whitespace-pre-line">{n.text}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-col gap-2">
                  <Textarea
                    aria-label="New note"
                    rows={2}
                    placeholder="Visible to HR and the hiring manager"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <div>
                    <Button
                      size="sm"
                      disabled={!note.trim()}
                      loading={addNote.isPending}
                      onClick={() => addNote.mutate(undefined)}
                    >
                      Add note
                    </Button>
                  </div>
                </div>
              </div>
            </Surface>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          <Surface className="flex flex-col gap-4 p-5">
            <DetailList
              items={[
                [
                  'Email',
                  <a
                    key="e"
                    href={`mailto:${c.email}`}
                    className="text-adire hover:underline"
                  >
                    {c.email}
                  </a>,
                ],
                ['Phone', c.phone || '—'],
                [
                  'Source',
                  SOURCE_LABEL[c.source] +
                    (nameOf(c.referredBy) ? `: ${nameOf(c.referredBy)}` : ''),
                ],
                ...(a.createdAt
                  ? ([['Applied', formatDate(a.createdAt)]] as Array<[string, string]>)
                  : []),
              ]}
            />
            <div className="flex flex-wrap gap-2">
              {c.cv ? (
                <Button size="sm" onClick={openCv}>
                  <FileText />
                  Open CV
                </Button>
              ) : (
                <span className="text-sm text-muted">No CV</span>
              )}
              {c.profileUrl ? (
                <Button asChild size="sm" variant="ghost">
                  <a href={c.profileUrl} target="_blank" rel="noreferrer noopener">
                    Profile link
                  </a>
                </Button>
              ) : null}
            </div>
            {a.coverNote ? (
              <div className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Cover note</span>
                <p className="whitespace-pre-line">{a.coverNote}</p>
              </div>
            ) : null}
          </Surface>

          {canRun && a.stage !== 'hired' ? (
            <Surface className="flex flex-col gap-3 p-5">
              <h2 className="font-[560]">Move to another stage</h2>
              <Select
                aria-label="New stage"
                value={stage}
                onChange={(e) => setStage(e.target.value as Stage)}
              >
                <option value="">Choose a stage</option>
                {moves.map((s) => (
                  <option key={s} value={s}>
                    {s === 'rejected'
                      ? 'Reject'
                      : s === 'withdrawn'
                        ? 'They withdrew'
                        : STAGE_LABEL[s]}
                  </option>
                ))}
              </Select>
              {stage ? (
                <Textarea
                  aria-label="Reason"
                  rows={2}
                  placeholder={
                    stage === 'rejected'
                      ? 'Reason (kept on record, not sent)'
                      : 'Note (optional)'
                  }
                  value={stageNote}
                  onChange={(e) => setStageNote(e.target.value)}
                />
              ) : null}
              <div>
                <Button
                  size="sm"
                  disabled={!stage}
                  loading={move.isPending}
                  onClick={() => move.mutate(undefined)}
                >
                  Move
                </Button>
              </div>
            </Surface>
          ) : null}

          {a.history?.length ? (
            <Surface className="p-5">
              <h2 className="mb-3 font-[560]">History</h2>
              <ol className="flex flex-col gap-2 border-l-2 border-line pl-4 text-sm">
                {[...a.history].reverse().map((h, n) => (
                  <li key={n}>
                    <span className="font-[560]">{STAGE_LABEL[h.stage]}</span>
                    <span className="text-muted">
                      {' '}
                      · {formatDate(h.at)}
                      {h.by?.name ? ` · ${h.by.name}` : ''}
                    </span>
                    {h.note ? <p className="text-muted">{h.note}</p> : null}
                  </li>
                ))}
              </ol>
            </Surface>
          ) : null}

          {view.otherApplications.length ? (
            <Surface className="p-5">
              <h2 className="mb-2 font-[560]">Also applied for</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {view.otherApplications.map((o) => (
                  <li key={o._id} className="flex justify-between gap-2">
                    <Link
                      to={`/hiring/applications/${o._id}`}
                      className="hover:underline"
                    >
                      {o.requisition.title}
                    </Link>
                    <StageBadge stage={o.stage} />
                  </li>
                ))}
              </ul>
            </Surface>
          ) : null}
        </div>
      </div>
      {scheduling ? (
        <InterviewDialog
          open
          onOpenChange={setScheduling}
          applicationId={a._id}
          candidateName={c.name}
        />
      ) : null}
      {offering ? (
        <OfferDialog
          open
          onOpenChange={setOffering}
          applicationId={a._id}
          requisition={r}
        />
      ) : null}
    </>
  );
};
