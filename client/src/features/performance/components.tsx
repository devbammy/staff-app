import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { EmptyState } from '@/components/ui/misc';
import { formatWorkDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import {
  RATING_LABEL,
  usePerfMutation,
  type Evidence,
  type Goal,
  type GoalLite,
  type KeyResult,
  type Pip,
  type PipStatus,
  type Stage,
} from './hooks';

// ---------- ratings ----------

/** 1–5 as a radio group; the chosen level is named beside it. */
export const RatingInput = ({
  value,
  onChange,
  label,
  disabled,
}: {
  value?: number;
  onChange: (v: number) => void;
  label: string;
  disabled?: boolean;
}) => (
  <div className="flex flex-wrap items-center gap-3">
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}: ${RATING_LABEL[n]}`}
          disabled={disabled}
          onClick={() => onChange(n)}
          className={cn(
            'size-9 rounded-control border text-sm font-[560] tabular transition-colors disabled:opacity-50',
            value && n <= value
              ? 'border-adire bg-adire text-on-adire'
              : 'border-line bg-surface text-muted hover:border-adire/60 hover:text-ink',
          )}
        >
          {n}
        </button>
      ))}
    </div>
    <span className="text-sm text-muted">
      {value ? RATING_LABEL[value] : 'Not rated'}
    </span>
  </div>
);

export const RatingText = ({ value }: { value?: number | null }) =>
  value ? (
    <span className="tabular">
      <span className="font-[560]">{value}</span>
      <span className="text-muted"> · {RATING_LABEL[value]}</span>
    </span>
  ) : (
    <span className="text-muted">—</span>
  );

const STAGE_TONE: Record<Stage, Tone> = {
  self: 'late',
  manager: 'late',
  calibration: 'adire',
  done: 'ontime',
};
export const StageBadge = ({ stage, label }: { stage: Stage; label?: string }) => (
  <Badge tone={STAGE_TONE[stage]}>
    {label ??
      {
        self: 'Self-review due',
        manager: 'With manager',
        calibration: 'Calibration',
        done: 'Finished',
      }[stage]}
  </Badge>
);

// ---------- evidence ----------

const Stat = ({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-sm text-muted">{label}</span>
    <span className="text-lg font-[560] tabular">{value}</span>
    {note ? <span className="text-xs text-muted">{note}</span> : null}
  </div>
);
const pct = (n: number | null) => (n == null ? '—' : `${n}%`);

/** Task and attendance figures for the review period. */
export const EvidencePanel = ({ inputs }: { inputs: Evidence }) => (
  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
    <Stat
      label="Tasks done"
      value={`${inputs.tasks.completed} of ${inputs.tasks.total}`}
      note={inputs.tasks.overdue ? `${inputs.tasks.overdue} overdue` : undefined}
    />
    <Stat
      label="Done on time"
      value={pct(inputs.tasks.onTimeRate)}
      note="By last update"
    />
    <Stat
      label="Days worked"
      value={String(inputs.attendance.present + inputs.attendance.late)}
      note={`${inputs.attendance.absent} absent · ${inputs.attendance.leave} on leave`}
    />
    <Stat
      label="On time"
      value={pct(inputs.attendance.punctualityRate)}
      note={`${inputs.attendance.late} late`}
    />
  </div>
);

// ---------- goals ----------

export const ProgressBar = ({ value, label }: { value: number; label: string }) => (
  <div className="flex items-center gap-3">
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 flex-1 overflow-hidden rounded-full bg-ink/10"
    >
      <div className="h-full rounded-full bg-adire" style={{ width: `${value}%` }} />
    </div>
    <span className="w-10 text-right text-sm tabular">{value}%</span>
  </div>
);

export const GoalSummaryList = ({ goals }: { goals: GoalLite[] }) =>
  goals.length ? (
    <ul className="flex flex-col gap-3">
      {goals.map((g) => (
        <li key={g._id} className="flex flex-col gap-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-[560]">{g.title}</span>
            <span className="text-xs text-muted">
              {g.status === 'done'
                ? 'Done'
                : g.dueDate
                  ? `Due ${formatWorkDate(g.dueDate)}`
                  : 'No due date'}
            </span>
          </div>
          <ProgressBar value={g.progress} label={`${g.title} progress`} />
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted">No goals set for this period.</p>
  );

interface GoalDraft {
  title: string;
  description: string;
  dueDate: string;
  progress: number;
  keyResults: KeyResult[];
}
const emptyDraft: GoalDraft = {
  title: '',
  description: '',
  dueDate: '',
  progress: 0,
  keyResults: [],
};

/** Add or edit a goal, with optional key results. */
export const GoalDialog = ({
  open,
  onOpenChange,
  goal,
  staffId,
  staffName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  goal?: Goal | null;
  staffId?: string;
  staffName?: string;
}) => {
  const [draft, setDraft] = useState<GoalDraft>(emptyDraft);
  const [seeded, setSeeded] = useState<string | null>(null);
  const key = goal?._id ?? 'new';
  if (open && seeded !== key) {
    setSeeded(key);
    setDraft(
      goal
        ? {
            title: goal.title,
            description: goal.description ?? '',
            dueDate: goal.dueDate?.slice(0, 10) ?? '',
            progress: goal.progress,
            keyResults: goal.keyResults.map((k) => ({ ...k })),
          }
        : emptyDraft,
    );
  }
  if (!open && seeded) setSeeded(null);

  const save = usePerfMutation(
    () => {
      const body = {
        title: draft.title,
        description: draft.description || null,
        dueDate: draft.dueDate || null,
        progress: draft.progress,
        keyResults: draft.keyResults
          .filter((k) => k.title.trim())
          .map((k) => ({
            title: k.title,
            target: Number(k.target),
            current: Number(k.current) || 0,
            unit: k.unit || null,
          })),
      };
      return goal
        ? api.put(`/performance/goals/${goal._id}`, body)
        : api.post('/performance/goals', { ...body, staff: staffId });
    },
    goal ? 'Goal saved' : 'Goal added',
    () => onOpenChange(false),
  );
  const setKr = (i: number, patch: Partial<KeyResult>) =>
    setDraft((d) => ({
      ...d,
      keyResults: d.keyResults.map((k, j) => (j === i ? { ...k, ...patch } : k)),
    }));
  const badKr = draft.keyResults.some((k) => k.title.trim() && !(Number(k.target) > 0));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={goal ? 'Edit goal' : staffName ? `New goal for ${staffName}` : 'New goal'}
        description="Key results are optional. With them, progress is worked out for you."
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              loading={save.isPending}
              disabled={!draft.title.trim() || badKr}
              onClick={() => save.mutate(undefined)}
            >
              {goal ? 'Save goal' : 'Add goal'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Goal">
            {(p) => (
              <Input
                {...p}
                value={draft.title}
                maxLength={160}
                placeholder="For example: Cut ticket response time"
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            )}
          </Field>
          <Field label="Details (optional)">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            )}
          </Field>
          <Field label="Due">
            {(p) => (
              <Input
                {...p}
                type="date"
                className="w-48"
                value={draft.dueDate}
                onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
              />
            )}
          </Field>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-[560]">Key results</legend>
            {draft.keyResults.map((k, i) => (
              <div
                key={i}
                className="grid grid-cols-[1fr_5rem_5rem_auto] items-end gap-2"
              >
                <Field label={i === 0 ? 'Result' : ' '}>
                  {(p) => (
                    <Input
                      {...p}
                      aria-label={`Key result ${i + 1}`}
                      value={k.title}
                      onChange={(e) => setKr(i, { title: e.target.value })}
                    />
                  )}
                </Field>
                <Field label={i === 0 ? 'Now' : ' '}>
                  {(p) => (
                    <Input
                      {...p}
                      aria-label={`Key result ${i + 1} current`}
                      type="number"
                      min={0}
                      value={k.current}
                      onChange={(e) => setKr(i, { current: Number(e.target.value) })}
                    />
                  )}
                </Field>
                <Field label={i === 0 ? 'Target' : ' '}>
                  {(p) => (
                    <Input
                      {...p}
                      aria-label={`Key result ${i + 1} target`}
                      type="number"
                      min={1}
                      value={k.target || ''}
                      onChange={(e) => setKr(i, { target: Number(e.target.value) })}
                    />
                  )}
                </Field>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove key result ${i + 1}`}
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      keyResults: d.keyResults.filter((_, j) => j !== i),
                    }))
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            {draft.keyResults.length < 8 ? (
              <div>
                <Button
                  size="sm"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      keyResults: [...d.keyResults, { title: '', target: 0, current: 0 }],
                    }))
                  }
                >
                  <Plus />
                  Add a key result
                </Button>
              </div>
            ) : null}
            {badKr ? (
              <p className="text-sm text-absent">
                Give each key result a target above 0.
              </p>
            ) : null}
          </fieldset>
          {!draft.keyResults.length ? (
            <Field label="Progress (%)">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0}
                  max={100}
                  className="w-28"
                  value={draft.progress}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      progress: Math.max(0, Math.min(100, Number(e.target.value))),
                    })
                  }
                />
              )}
            </Field>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** A person's goals with edit, mark done and drop. */
export const GoalList = ({
  goals,
  staffId,
  staffName,
  canEdit = true,
}: {
  goals: Goal[];
  staffId?: string;
  staffName?: string;
  canEdit?: boolean;
}) => {
  const [editing, setEditing] = useState<Goal | null | 'new'>(null);
  const setStatus = usePerfMutation(
    ({ id, status }: { id: string; status: Goal['status'] }) =>
      api.put(`/performance/goals/${id}`, { status }),
    ({ status }) =>
      status === 'done'
        ? 'Marked as done'
        : status === 'dropped'
          ? 'Goal dropped'
          : 'Goal reopened',
  );
  const visible = goals.filter((g) => g.status !== 'dropped');
  return (
    <>
      {visible.length ? (
        <ul className="divide-y divide-line">
          {visible.map((g) => (
            <li key={g._id} className="flex flex-col gap-2 px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-[560]">{g.title}</span>
                  <span className="text-xs text-muted">
                    {g.status === 'done'
                      ? 'Done'
                      : g.dueDate
                        ? `Due ${formatWorkDate(g.dueDate)}`
                        : 'No due date'}
                  </span>
                </div>
                {canEdit ? (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(g)}>
                      Edit
                    </Button>
                    {g.status === 'active' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={setStatus.isPending && setStatus.variables?.id === g._id}
                        onClick={() => setStatus.mutate({ id: g._id, status: 'done' })}
                      >
                        Mark done
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setStatus.mutate({ id: g._id, status: 'active' })}
                      >
                        Reopen
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted"
                      onClick={() => setStatus.mutate({ id: g._id, status: 'dropped' })}
                    >
                      Drop
                    </Button>
                  </div>
                ) : null}
              </div>
              <ProgressBar value={g.progress} label={`${g.title} progress`} />
              {g.keyResults.length ? (
                <ul className="flex flex-col gap-1 text-sm text-muted">
                  {g.keyResults.map((k) => (
                    <li key={k._id ?? k.title} className="flex justify-between gap-3">
                      <span>{k.title}</span>
                      <span className="tabular">
                        {k.current} / {k.target}
                        {k.unit ? ` ${k.unit}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No goals yet">
          Goals give a review something concrete to look back on. Add two or three for
          this quarter.
        </EmptyState>
      )}
      {canEdit ? (
        <div className="border-t border-line px-5 py-3">
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus />
            Add a goal
          </Button>
        </div>
      ) : null}
      <GoalDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        goal={editing === 'new' ? null : editing}
        staffId={staffId}
        staffName={staffName}
      />
    </>
  );
};

// ---------- PIPs ----------

const PIP_TONE: Record<PipStatus, Tone> = {
  active: 'late',
  extended: 'late',
  passed: 'ontime',
  failed: 'absent',
  cancelled: 'neutral',
};
const PIP_LABEL: Record<PipStatus, string> = {
  active: 'In progress',
  extended: 'Extended',
  passed: 'Passed',
  failed: 'Not passed',
  cancelled: 'Cancelled',
};
export const PipBadge = ({ status }: { status: PipStatus }) => (
  <Badge tone={PIP_TONE[status]}>{PIP_LABEL[status]}</Badge>
);

const OBJ_LABEL = { open: 'Open', met: 'Met', not_met: 'Not met' } as const;

/** Objectives, check-ins and the outcome; managers and HR can act. */
export const PipDetail = ({ pip, canManage }: { pip: Pip; canManage: boolean }) => {
  const [note, setNote] = useState('');
  const [statuses, setStatuses] = useState<
    Record<string, Pip['objectives'][number]['status']>
  >({});
  const [closing, setClosing] = useState(false);
  const live = pip.status === 'active' || pip.status === 'extended';
  const checkIn = usePerfMutation(
    () =>
      api.post(`/performance/pips/${pip._id}/check-in`, {
        note,
        objectives: Object.entries(statuses).map(([id, status]) => ({ id, status })),
      }),
    'Check-in saved',
    () => {
      setNote('');
      setStatuses({});
    },
  );
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="pip-why" className="flex flex-col gap-2">
        <h2 id="pip-why" className="font-[560]">
          Why this plan
        </h2>
        <p className="max-w-prose whitespace-pre-line">{pip.reason}</p>
        <p className="text-sm text-muted">
          {formatWorkDate(pip.startDate)} to {formatWorkDate(pip.endDate)}
        </p>
      </section>

      <section aria-labelledby="pip-obj" className="flex flex-col gap-2">
        <h2 id="pip-obj" className="font-[560]">
          Objectives
        </h2>
        <ul className="divide-y divide-line rounded-surface border border-line">
          {pip.objectives.map((o) => (
            <li
              key={o._id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="flex min-w-0 flex-col">
                <span className="font-[560]">{o.title}</span>
                {o.measure ? (
                  <span className="text-sm text-muted">{o.measure}</span>
                ) : null}
              </div>
              {canManage && live ? (
                <Select
                  aria-label={`Status of ${o.title}`}
                  className="w-32"
                  value={statuses[o._id] ?? o.status}
                  onChange={(e) =>
                    setStatuses({
                      ...statuses,
                      [o._id]: e.target.value as 'open' | 'met' | 'not_met',
                    })
                  }
                >
                  <option value="open">Open</option>
                  <option value="met">Met</option>
                  <option value="not_met">Not met</option>
                </Select>
              ) : (
                <Badge
                  tone={
                    o.status === 'met'
                      ? 'ontime'
                      : o.status === 'not_met'
                        ? 'absent'
                        : 'neutral'
                  }
                >
                  {OBJ_LABEL[o.status]}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="pip-checkins" className="flex flex-col gap-3">
        <h2 id="pip-checkins" className="font-[560]">
          Check-ins
        </h2>
        {pip.checkIns.length ? (
          <ol className="flex flex-col gap-3 border-l-2 border-line pl-4">
            {[...pip.checkIns].reverse().map((c) => (
              <li key={c._id} className="flex flex-col gap-0.5">
                <span className="text-xs text-muted">
                  {formatWorkDate(c.date)}
                  {c.by?.name ? ` · ${c.by.name}` : ''}
                </span>
                <p className="whitespace-pre-line">{c.note}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">No check-ins yet.</p>
        )}
        {canManage && live ? (
          <div className="flex flex-col gap-2">
            <Field label="New check-in">
              {(p) => (
                <Textarea
                  {...p}
                  rows={3}
                  value={note}
                  placeholder="What went well, what still needs work, what's next"
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                disabled={!note.trim()}
                loading={checkIn.isPending}
                onClick={() => checkIn.mutate(undefined)}
              >
                Save check-in
              </Button>
              <Button onClick={() => setClosing(true)}>Record the outcome</Button>
            </div>
          </div>
        ) : null}
      </section>

      {!live ? (
        <section aria-labelledby="pip-outcome" className="flex flex-col gap-1">
          <h2 id="pip-outcome" className="font-[560]">
            Outcome
          </h2>
          <div>
            <PipBadge status={pip.status} />
          </div>
          {pip.outcomeNote ? (
            <p className="max-w-prose whitespace-pre-line">{pip.outcomeNote}</p>
          ) : null}
        </section>
      ) : null}
      <ClosePipDialog pip={pip} open={closing} onOpenChange={setClosing} />
    </div>
  );
};

const ClosePipDialog = ({
  pip,
  open,
  onOpenChange,
}: {
  pip: Pip;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const [outcome, setOutcome] = useState<'passed' | 'failed' | 'extended' | 'cancelled'>(
    'passed',
  );
  const [note, setNote] = useState('');
  const [endDate, setEndDate] = useState('');
  const close = usePerfMutation(
    () =>
      api.post(`/performance/pips/${pip._id}/close`, {
        outcome,
        note,
        endDate: outcome === 'extended' ? endDate : null,
      }),
    outcome === 'extended' ? 'Plan extended' : 'Outcome recorded',
    () => onOpenChange(false),
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Record the outcome"
        description="The person sees the outcome and your note."
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              loading={close.isPending}
              disabled={!note.trim() || (outcome === 'extended' && !endDate)}
              onClick={() => close.mutate(undefined)}
            >
              {outcome === 'extended' ? 'Extend plan' : 'Record outcome'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Outcome">
            {(p) => (
              <Select
                {...p}
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as typeof outcome)}
              >
                <option value="passed">Passed: objectives met</option>
                <option value="failed">Not passed</option>
                <option value="extended">Extend the plan</option>
                <option value="cancelled">Cancel the plan</option>
              </Select>
            )}
          </Field>
          {outcome === 'extended' ? (
            <Field label="New end date">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  className="w-48"
                  min={pip.endDate.slice(0, 10)}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          <Field label="Note">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Start a plan for someone (line manager or HR). */
export const NewPipDialog = ({
  open,
  onOpenChange,
  people,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  people: Array<{ _id: string; name: string }>;
  onCreated?: (id: string) => void;
}) => {
  const [staff, setStaff] = useState('');
  const [reason, setReason] = useState('');
  const [startDate, setStart] = useState('');
  const [endDate, setEnd] = useState('');
  const [objectives, setObjectives] = useState([{ title: '', measure: '' }]);
  const create = usePerfMutation(
    async () => {
      const r = await api.post<{ pip: Pip }>('/performance/pips', {
        staff,
        reason,
        startDate,
        endDate,
        objectives: objectives
          .filter((o) => o.title.trim())
          .map((o) => ({ title: o.title, measure: o.measure || null })),
      });
      onCreated?.(r.pip._id);
    },
    'Plan started',
    () => onOpenChange(false),
  );
  const ready =
    staff &&
    reason.trim() &&
    startDate &&
    endDate &&
    endDate > startDate &&
    objectives.some((o) => o.title.trim());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Start an improvement plan"
        description="Agree clear objectives and check in regularly. The person can see the plan."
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
              Start plan
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Person">
            {(p) => (
              <Select {...p} value={staff} onChange={(e) => setStaff(e.target.value)}>
                <option value="">Choose someone</option>
                {people.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Why this plan">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-3">
            <Field label="Starts">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={startDate}
                  onChange={(e) => setStart(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="Ends"
              error={
                endDate && startDate && endDate <= startDate
                  ? 'Must be after the start'
                  : undefined
              }
            >
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={endDate}
                  onChange={(e) => setEnd(e.target.value)}
                />
              )}
            </Field>
          </div>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-[560]">Objectives</legend>
            {objectives.map((o, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-2">
                <Input
                  aria-label={`Objective ${i + 1}`}
                  placeholder="Objective"
                  value={o.title}
                  onChange={(e) =>
                    setObjectives(
                      objectives.map((x, j) =>
                        j === i ? { ...x, title: e.target.value } : x,
                      ),
                    )
                  }
                />
                <Input
                  aria-label={`Objective ${i + 1} measure`}
                  placeholder="How it's measured"
                  value={o.measure}
                  onChange={(e) =>
                    setObjectives(
                      objectives.map((x, j) =>
                        j === i ? { ...x, measure: e.target.value } : x,
                      ),
                    )
                  }
                />
              </div>
            ))}
            {objectives.length < 10 ? (
              <div>
                <Button
                  size="sm"
                  onClick={() =>
                    setObjectives([...objectives, { title: '', measure: '' }])
                  }
                >
                  <Plus />
                  Add an objective
                </Button>
              </div>
            ) : null}
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
};
