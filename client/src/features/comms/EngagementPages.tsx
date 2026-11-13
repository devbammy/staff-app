import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Cake, ChevronLeft, PartyPopper } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { ErrorNote, Skeleton, Surface, SurfaceHeader } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/page';
import { formatDate, formatWorkDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import {
  useCelebrations,
  useCommsMutation,
  useMySurveys,
  type FeedbackThread,
  type SurveyQuestion,
} from './hooks';

// ======================= answer a survey =======================

const Scale = ({
  q,
  value,
  onChange,
}: {
  q: SurveyQuestion;
  value?: number;
  onChange: (v: number) => void;
}) => {
  const range =
    q.kind === 'enps' ? Array.from({ length: 11 }, (_, i) => i) : [1, 2, 3, 4, 5];
  const ends =
    q.kind === 'enps'
      ? ['Not at all likely', 'Extremely likely']
      : ['Strongly disagree', 'Strongly agree'];
  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label={q.text} className="flex flex-wrap gap-1">
        {range.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={String(n)}
            onClick={() => onChange(n)}
            className={cn(
              'size-9 rounded-control border text-sm tabular',
              value === n
                ? 'border-adire bg-adire text-on-adire'
                : 'border-line bg-surface hover:border-adire/60',
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex max-w-md justify-between text-xs text-muted" aria-hidden>
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  );
};

export const SurveyPage = () => {
  const { id = '' } = useParams();
  const q = useMySurveys();
  const navigate = useNavigate();
  const [answers, setAnswers] = useState<Record<string, number | string>>({});
  const send = useCommsMutation(
    () =>
      api.post(`/engagement/surveys/${id}/respond`, {
        answers: Object.entries(answers)
          .filter(([, v]) => v !== '')
          .map(([key, value]) => ({ key, value })),
      }),
    'Thank you. Your answers are in.',
    () => navigate('/staff'),
  );
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data.find((x) => x._id === id);
  if (!s) {
    return (
      <>
        <PageHeader title="Survey closed" />
        <p className="text-muted">This survey has closed or isn’t for you.</p>
      </>
    );
  }
  if (s.answered) {
    return (
      <>
        <PageHeader title={s.title} />
        <Surface className="p-5">
          <p>You’ve already answered this survey. Thank you.</p>
        </Surface>
      </>
    );
  }
  const ready = s.questions.every(
    (x) => !x.required || (answers[x.key] !== undefined && answers[x.key] !== ''),
  );
  return (
    <>
      <PageHeader
        back={
          <Link
            to="/staff"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
            Today
          </Link>
        }
        title={s.title}
        description={s.closesAt ? `Open until ${formatWorkDate(s.closesAt)}` : undefined}
      />
      <Surface className="flex flex-col gap-6 p-5">
        {s.anonymous ? (
          <p className="rounded-control bg-adire-soft/50 px-4 py-3 text-sm">
            <span className="font-[560]">Anonymous.</span> We record that you took part,
            separately from your answers. Results are only shown once enough people have
            answered, so no one can be singled out.
          </p>
        ) : (
          <p className="rounded-control bg-late-soft px-4 py-3 text-sm">
            This survey isn’t anonymous: HR sees your name with your answers.
          </p>
        )}
        {s.intro ? <p className="max-w-prose text-muted">{s.intro}</p> : null}
        <ol className="flex flex-col gap-6">
          {s.questions.map((qn, i) => (
            <li key={qn.key} className="flex flex-col gap-2">
              <span className="font-[560]">
                {i + 1}. {qn.text}
                {!qn.required ? (
                  <span className="font-normal text-muted"> (optional)</span>
                ) : null}
              </span>
              {qn.kind === 'scale' || qn.kind === 'enps' ? (
                <Scale
                  q={qn}
                  value={answers[qn.key] as number | undefined}
                  onChange={(v) => setAnswers({ ...answers, [qn.key]: v })}
                />
              ) : qn.kind === 'choice' ? (
                <div
                  role="radiogroup"
                  aria-label={qn.text}
                  className="flex flex-col gap-2"
                >
                  {qn.options.map((o) => (
                    <label key={o} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name={qn.key}
                        checked={answers[qn.key] === o}
                        onChange={() => setAnswers({ ...answers, [qn.key]: o })}
                      />
                      {o}
                    </label>
                  ))}
                </div>
              ) : (
                <Textarea
                  aria-label={qn.text}
                  rows={3}
                  maxLength={2000}
                  value={(answers[qn.key] as string) ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [qn.key]: e.target.value })}
                />
              )}
            </li>
          ))}
        </ol>
        <div>
          <Button
            variant="primary"
            disabled={!ready}
            loading={send.isPending}
            onClick={() => send.mutate(undefined)}
          >
            Send answers
          </Button>
        </div>
      </Surface>
    </>
  );
};

// ======================= anonymous feedback =======================

const TOPICS: Array<[string, string]> = [
  ['idea', 'An idea'],
  ['concern', 'A concern'],
  ['praise', 'Praise'],
  ['other', 'Something else'],
];

export const FeedbackPage = () => {
  const [topic, setTopic] = useState('idea');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [lookup, setLookup] = useState('');
  const [thread, setThread] = useState<FeedbackThread | null>(null);
  const [reply, setReply] = useState('');
  const send = useCommsMutation(
    () => api.post<{ code: string }>('/engagement/feedback', { topic, message }),
    undefined,
    (r) => {
      setCode(r.code);
      setMessage('');
    },
  );
  const check = useCommsMutation(
    () =>
      api.post<{ feedback: FeedbackThread }>('/engagement/feedback/lookup', {
        code: lookup,
      }),
    undefined,
    (r) => setThread(r.feedback),
  );
  const answer = useCommsMutation(
    () =>
      api.post<{ feedback: FeedbackThread }>('/engagement/feedback/reply', {
        code: lookup,
        message: reply,
      }),
    'Sent',
    (r) => {
      setThread(r.feedback);
      setReply('');
    },
  );
  return (
    <>
      <PageHeader
        title="Speak up"
        description="Tell HR something without your name on it. Ideas, concerns or praise."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Surface className="flex flex-col gap-4 p-5">
          <h2 className="font-[560]">Send anonymous feedback</h2>
          <p className="text-sm text-muted">
            Your name, email and the time you sent it aren’t stored or logged. Leave out
            details that would identify you if you want to stay anonymous.
          </p>
          {code ? (
            <div
              className="flex flex-col gap-2 rounded-control border border-adire/40 bg-adire-soft/40 p-4"
              role="status"
            >
              <span className="font-[560]">Sent. Keep this code to read HR’s reply:</span>
              <span className="font-mono text-2xl tracking-widest">{code}</span>
              <span className="text-sm text-muted">
                It’s shown only once. Write it down or take a screenshot.
              </span>
              <div>
                <Button size="sm" onClick={() => setCode(null)}>
                  Send another
                </Button>
              </div>
            </div>
          ) : (
            <>
              <Field label="It’s about">
                {(p) => (
                  <Select {...p} value={topic} onChange={(e) => setTopic(e.target.value)}>
                    {TOPICS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Your message">
                {(p) => (
                  <Textarea
                    {...p}
                    rows={6}
                    maxLength={4000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                )}
              </Field>
              <div>
                <Button
                  variant="primary"
                  disabled={!message.trim()}
                  loading={send.isPending}
                  onClick={() => send.mutate(undefined)}
                >
                  Send anonymously
                </Button>
              </div>
            </>
          )}
        </Surface>
        <Surface className="flex flex-col gap-4 p-5">
          <h2 className="font-[560]">Check for a reply</h2>
          <div className="flex items-end gap-2">
            <Field label="Your code" className="flex-1">
              {(p) => (
                <Input
                  {...p}
                  className="font-mono uppercase tracking-widest"
                  maxLength={8}
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value.toUpperCase())}
                />
              )}
            </Field>
            <Button
              disabled={lookup.length !== 8}
              loading={check.isPending}
              onClick={() => check.mutate(undefined)}
            >
              Check
            </Button>
          </div>
          {thread ? (
            <div className="flex flex-col gap-3">
              <div className="rounded-surface bg-surface-2 px-3.5 py-2.5 text-sm">
                <span className="block text-xs text-muted">
                  You, {formatWorkDate(thread.day)}
                </span>
                <p className="whitespace-pre-line">{thread.message}</p>
              </div>
              {thread.replies.map((r, i) => (
                <div
                  key={i}
                  className={cn(
                    'rounded-surface px-3.5 py-2.5 text-sm',
                    r.from === 'hr' ? 'bg-adire-soft/50' : 'bg-surface-2',
                  )}
                >
                  <span className="block text-xs text-muted">
                    {r.from === 'hr' ? (r.by ?? 'HR') : 'You'}, {formatWorkDate(r.day)}
                  </span>
                  <p className="whitespace-pre-line">{r.message}</p>
                </div>
              ))}
              {!thread.replies.some((r) => r.from === 'hr') ? (
                <p className="text-sm text-muted">No reply yet.</p>
              ) : null}
              {thread.status !== 'closed' ? (
                <div className="flex flex-col gap-2">
                  <Textarea
                    aria-label="Reply to HR"
                    rows={3}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <div>
                    <Button
                      size="sm"
                      disabled={!reply.trim()}
                      loading={answer.isPending}
                      onClick={() => answer.mutate(undefined)}
                    >
                      Reply anonymously
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted">HR has closed this conversation.</p>
              )}
            </div>
          ) : null}
        </Surface>
      </div>
    </>
  );
};

// ======================= Today cards =======================

export const SurveysCard = () => {
  const q = useMySurveys();
  const waiting = q.data?.filter((s) => !s.answered) ?? [];
  if (!waiting.length) return null;
  return (
    <Surface aria-labelledby="surveys">
      <SurfaceHeader id="surveys" title="Quick surveys" />
      <ul className="divide-y divide-line">
        {waiting.map((s) => (
          <li
            key={s._id}
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
          >
            <span className="text-sm">
              {s.title}
              <span className="text-muted">
                {' '}
                · {s.questions.length} question{s.questions.length === 1 ? '' : 's'}
                {s.anonymous ? ', anonymous' : ''}
              </span>
            </span>
            <Button asChild size="sm" variant="primary">
              <Link to={`/surveys/${s._id}`}>Answer</Link>
            </Button>
          </li>
        ))}
      </ul>
    </Surface>
  );
};

export const CelebrationsCard = () => {
  const q = useCelebrations(14);
  if (!q.data?.length) return null;
  return (
    <Surface aria-labelledby="celebrations">
      <SurfaceHeader id="celebrations" title="Celebrations" />
      <ul className="divide-y divide-line">
        {q.data.slice(0, 6).map((c) => (
          <li
            key={`${c.kind}-${c.staff._id}`}
            className="flex items-center gap-3 px-5 py-3"
          >
            {c.kind === 'birthday' ? (
              <Cake className="size-4 shrink-0 text-adire" aria-hidden />
            ) : (
              <PartyPopper className="size-4 shrink-0 text-adire" aria-hidden />
            )}
            <span className="min-w-0 flex-1 text-sm">
              <span className="font-[560]">{c.staff.name}</span>
              <span className="text-muted">
                {' '}
                {c.kind === 'birthday'
                  ? 'birthday'
                  : `${c.years} year${c.years === 1 ? '' : 's'} with us`}
                {c.staff.department ? ` · ${c.staff.department}` : ''}
              </span>
            </span>
            <span
              className={cn('text-sm', c.today ? 'font-[560] text-adire' : 'text-muted')}
            >
              {c.today ? 'Today' : formatDate(c.date).replace(/,?\s*\d{4}$/, '')}
            </span>
          </li>
        ))}
      </ul>
    </Surface>
  );
};
