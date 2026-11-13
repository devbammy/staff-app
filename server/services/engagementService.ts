import crypto from 'node:crypto';
import type { Request } from 'express';
import EmployeeProfile from '../models/EmployeeProfile.js';
import Feedback from '../models/Feedback.js';
import NotificationPreference from '../models/NotificationPreference.js';
import Staff from '../models/Staff.js';
import Survey, { SurveyParticipation, SurveyResponse } from '../models/Survey.js';
import { AppError } from '../lib/errors.js';
import { addDays, lagosParts, workDateOf } from '../lib/time.js';
import { withTransaction } from '../lib/transactions.js';
import { recordAudit } from './auditService.js';
import { notify, staffWithAdminRoles } from './notifyService.js';
import { getSettings } from './settingsService.js';
import type { Id } from '../types/common.js';

/** Pulse surveys, anonymous feedback, birthdays and anniversaries [3.7]. */
const actor = (req: Request) => ({ id: req.staff!.id, name: req.staff!.name });

// ===================== surveys =====================

type QuestionInput = {
  key?: string;
  kind: 'scale' | 'enps' | 'choice' | 'text';
  text: string;
  options?: string[];
  required?: boolean;
};
export interface SurveyInput {
  title: string;
  intro?: string | null;
  questions: QuestionInput[];
  anonymous: boolean;
  audience: 'all' | 'departments';
  departments?: string[];
  closesAt?: Date | null;
}

const normalise = (questions: QuestionInput[]) =>
  questions.map((q, i) => {
    if (q.kind === 'choice' && (q.options?.filter(Boolean).length ?? 0) < 2) {
      throw new AppError(`Question ${i + 1}: give at least two choices`);
    }
    return {
      key: q.key || `q${i + 1}`,
      kind: q.kind,
      text: q.text,
      options: q.kind === 'choice' ? q.options!.filter(Boolean) : [],
      required: q.kind === 'text' ? Boolean(q.required) : (q.required ?? true),
    };
  });

export const createSurvey = async (req: Request, input: SurveyInput) => {
  const s = await Survey.create({
    ...input,
    intro: input.intro ?? undefined,
    questions: normalise(input.questions),
    departments: input.audience === 'departments' ? input.departments : [],
    createdBy: actor(req),
  });
  await recordAudit(req, {
    action: 'survey.create',
    entity: { type: 'Survey', id: s._id, label: s.title },
    after: { anonymous: s.anonymous, questions: s.questions.length },
  });
  return s;
};

export const surveyOr404 = async (id: Id) => {
  const s = await Survey.findById(id);
  if (!s) throw new AppError('Survey not found', 404);
  return s;
};

export const updateDraft = async (req: Request, id: Id, input: SurveyInput) => {
  const s = await surveyOr404(id);
  if (s.status !== 'draft') throw new AppError('A survey can’t change once it’s open');
  s.set({
    ...input,
    questions: normalise(input.questions),
    departments: input.audience === 'departments' ? input.departments : [],
  });
  await s.save();
  return s;
};

export const openSurvey = async (req: Request, id: Id) => {
  const s = await surveyOr404(id);
  if (s.status !== 'draft') throw new AppError('This survey has already been opened');
  if (s.audience === 'departments' && !s.departments.length)
    throw new AppError('Choose at least one department');
  const people = await Staff.find({
    status: { $ne: 'terminated' },
    role: { $ne: 'admin' },
    ...(s.audience === 'departments' ? { department: { $in: s.departments } } : {}),
  })
    .select('_id')
    .lean();
  const { minSurveyResponses } = (await getSettings()).helpdesk;
  if (s.anonymous && people.length < minSurveyResponses) {
    throw new AppError(`An anonymous survey needs at least ${minSurveyResponses} people`);
  }
  s.set({ status: 'open', opensAt: new Date(), recipients: people.map((p) => p._id) });
  await s.save();
  await recordAudit(req, {
    action: 'survey.open',
    entity: { type: 'Survey', id: s._id, label: s.title },
    after: { recipients: people.length },
  });
  await notify(
    people.map((p) => p._id),
    {
      category: 'announcements',
      title: `Quick survey: ${s.title}`,
      body: `${s.questions.length} question${s.questions.length === 1 ? '' : 's'}${s.anonymous ? ', anonymous' : ''}.${
        s.closesAt ? ` Open until ${s.closesAt.toISOString().slice(0, 10)}.` : ''
      }`,
      link: `/surveys/${s._id}`,
    },
  );
  return s;
};

export const closeSurvey = async (req: Request, id: Id) => {
  const s = await surveyOr404(id);
  if (s.status !== 'open') throw new AppError('This survey isn’t open');
  s.set({ status: 'closed', closesAt: new Date() });
  await s.save();
  await recordAudit(req, {
    action: 'survey.close',
    entity: { type: 'Survey', id: s._id, label: s.title },
  });
  return s;
};

const isOpen = (s: InstanceType<typeof Survey>) =>
  s.status === 'open' && (!s.closesAt || s.closesAt.getTime() > Date.now());

/** Surveys open to me, and whether I've answered. */
export const mySurveys = async (staffId: Id) => {
  const list = await Survey.find({ status: 'open', recipients: staffId })
    .select('title intro anonymous closesAt questions opensAt')
    .sort({ opensAt: -1 })
    .lean();
  const done = new Set(
    (
      await SurveyParticipation.find({
        staff: staffId,
        survey: { $in: list.map((s) => s._id) },
      }).lean()
    ).map((p) => String(p.survey)),
  );
  return list
    .filter((s) => !s.closesAt || s.closesAt.getTime() > Date.now())
    .map((s) => ({ ...s, answered: done.has(String(s._id)) }));
};

/**
 * Record one answer set. Participation and the response are written
 * together; the request isn't logged or audited with the person.
 */
export const respond = async (
  req: Request,
  id: Id,
  answers: Array<{ key: string; value: number | string }>,
) => {
  const s = await surveyOr404(id);
  if (!isOpen(s)) throw new AppError('This survey is closed');
  if (!s.recipients.some((r) => String(r) === req.staff!.id))
    throw new AppError('Survey not found', 404);
  const given = new Map(answers.map((a) => [a.key, a.value]));
  const clean: Array<{ key: string; value: number | string }> = [];
  for (const q of s.questions) {
    const v = given.get(q.key);
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (q.required) throw new AppError(`Answer: ${q.text}`);
      continue;
    }
    if (
      q.kind === 'scale' &&
      !(Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5)
    ) {
      throw new AppError(`Choose 1 to 5 for: ${q.text}`);
    }
    if (
      q.kind === 'enps' &&
      !(Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10)
    ) {
      throw new AppError(`Choose 0 to 10 for: ${q.text}`);
    }
    if (q.kind === 'choice' && !q.options.includes(String(v)))
      throw new AppError(`Pick one of the choices for: ${q.text}`);
    if (q.kind === 'text' && (typeof v !== 'string' || v.length > 2000))
      throw new AppError('Keep comments under 2000 characters');
    clean.push({ key: q.key, value: q.kind === 'text' ? String(v).trim() : v });
  }
  const me = await Staff.findById(req.staff!.id).select('department').lean();
  await withTransaction(async (session) => {
    try {
      await SurveyParticipation.create(
        [{ survey: s._id, staff: req.staff!.id, day: workDateOf(new Date()) }],
        {
          session: session ?? undefined,
        },
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000)
        throw new AppError('You’ve already answered this survey');
      throw error;
    }
    await SurveyResponse.create(
      [
        {
          survey: s._id,
          answers: clean,
          department: me?.department ?? null,
          staff: s.anonymous ? null : req.staff!.id,
        },
      ],
      { session: session ?? undefined },
    );
  });
};

/** Stable but meaningless order for comments (not submission order). */
const shuffleKey = (text: string) => crypto.createHash('sha1').update(text).digest('hex');

type Question = { key: string; kind: string; text: string; options: string[] };

const summarise = (
  questions: Question[],
  rows: Array<{ answers: Array<{ key: string; value: unknown }> }>,
) =>
  questions.map((q) => {
    const values = rows.flatMap((r) =>
      r.answers.filter((a) => a.key === q.key).map((a) => a.value),
    );
    if (q.kind === 'scale' || q.kind === 'enps') {
      const nums = values.map(Number);
      const max = q.kind === 'scale' ? 5 : 10;
      const min = q.kind === 'scale' ? 1 : 0;
      const counts = Array.from({ length: max - min + 1 }, (_, i) => ({
        value: min + i,
        count: nums.filter((n) => n === min + i).length,
      }));
      const average = nums.length
        ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10
        : null;
      const enps =
        q.kind === 'enps' && nums.length
          ? Math.round(
              ((nums.filter((n) => n >= 9).length - nums.filter((n) => n <= 6).length) /
                nums.length) *
                100,
            )
          : undefined;
      return {
        key: q.key,
        kind: q.kind,
        text: q.text,
        answered: nums.length,
        average,
        counts,
        enps,
      };
    }
    if (q.kind === 'choice') {
      return {
        key: q.key,
        kind: q.kind,
        text: q.text,
        answered: values.length,
        counts: q.options.map((o) => ({
          value: o,
          count: values.filter((v) => v === o).length,
        })),
      };
    }
    return {
      key: q.key,
      kind: q.kind,
      text: q.text,
      answered: values.length,
      comments: (values as string[]).sort((a, b) =>
        shuffleKey(a).localeCompare(shuffleKey(b)),
      ),
    };
  });

/** Results with the minimum-group rule applied overall and per department. */
export const results = async (id: Id) => {
  const s = await surveyOr404(id);
  const { minSurveyResponses: min } = (await getSettings()).helpdesk;
  const [rows, participated] = await Promise.all([
    SurveyResponse.find({ survey: s._id }).populate('department', 'name').lean(),
    SurveyParticipation.countDocuments({ survey: s._id }),
  ]);
  const base = {
    survey: s,
    invited: s.recipients.length,
    responses: participated,
    minimum: min,
  };
  if (rows.length < min) return { ...base, hidden: true as const };
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const name = (r.department as { name?: string } | null)?.name ?? 'No department';
    groups.set(name, [...(groups.get(name) ?? []), r]);
  }
  const numeric = s.questions.filter((q) => q.kind === 'scale' || q.kind === 'enps');
  const departments = [...groups]
    .map(([name, list]) => ({
      name,
      responses: list.length,
      hidden: list.length < min,
      averages:
        list.length < min
          ? []
          : summarise(numeric, list).map((x) => ({
              key: x.key,
              average: 'average' in x ? x.average : null,
            })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    ...base,
    hidden: false as const,
    questions: summarise(s.questions, rows),
    departments,
  };
};

// ===================== anonymous feedback =====================

const hashCode = (code: string) =>
  crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

/** Sent without any link to the person. Returns the private code once. */
export const sendFeedback = async (input: { topic: string; message: string }) => {
  const code = crypto
    .randomBytes(6)
    .toString('base64url')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, 'X')
    .slice(0, 8);
  const f = await Feedback.create({
    topic: input.topic,
    message: input.message,
    codeHash: hashCode(code),
    day: workDateOf(new Date()),
  });
  await notify(await staffWithAdminRoles(['super_admin', 'hr_admin']), {
    category: 'approvals',
    title: 'New anonymous feedback',
    link: '/admin/engagement?tab=feedback',
  });
  return { code, id: f._id };
};

const byCode = async (code: string) => {
  const f = await Feedback.findOne({ codeHash: hashCode(code) });
  if (!f) throw new AppError('No feedback matches that code', 404);
  return f;
};

export const feedbackByCode = async (code: string) => {
  const f = await byCode(code);
  return {
    topic: f.topic,
    message: f.message,
    day: f.day,
    status: f.status,
    replies: f.replies,
  };
};

export const senderReply = async (code: string, message: string) => {
  const f = await byCode(code);
  if (f.status === 'closed') throw new AppError('HR has closed this conversation');
  f.replies.push({ from: 'sender', message, day: workDateOf(new Date()) });
  f.status = 'new';
  await f.save();
  await notify(await staffWithAdminRoles(['super_admin', 'hr_admin']), {
    category: 'approvals',
    title: 'Reply on anonymous feedback',
    link: '/admin/engagement?tab=feedback',
  });
};

export const hrReply = async (req: Request, id: Id, message: string, close: boolean) => {
  const f = await Feedback.findById(id);
  if (!f) throw new AppError('Feedback not found', 404);
  if (message)
    f.replies.push({
      from: 'hr',
      message,
      by: req.staff!.name,
      day: workDateOf(new Date()),
    });
  f.status = close
    ? 'closed'
    : message
      ? 'answered'
      : f.status === 'new'
        ? 'read'
        : f.status;
  await f.save();
  await recordAudit(req, {
    action: 'feedback.reply',
    entity: { type: 'Feedback', id: f._id },
    after: { status: f.status, replied: Boolean(message) },
  });
  return f;
};

// ===================== birthdays and anniversaries =====================

const monthDay = (d: Date) => {
  // Dates of birth and start dates are stored as UTC midnight of the day
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/** The next date (from today, Lagos) with this month and day; 29 Feb → 28 Feb in other years. */
const nextOccurrence = (today: Date, month: number, day: number) => {
  const y = today.getUTCFullYear();
  const make = (year: number) => {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return new Date(Date.UTC(year, month - 1, Math.min(day, last)));
  };
  const thisYear = make(y);
  return thisYear.getTime() >= today.getTime() ? thisYear : make(y + 1);
};

export interface Celebration {
  staff: {
    _id: string;
    name: string;
    jobTitle?: string | null;
    department?: string | null;
  };
  kind: 'birthday' | 'anniversary';
  date: Date;
  years?: number;
  today: boolean;
}

/**
 * Birthdays (day and month only, for people who allow it) and work
 * anniversaries (whole years) in the next `days` days, including today.
 */
export const upcomingCelebrations = async (
  days = 14,
  now = new Date(),
): Promise<Celebration[]> => {
  const today = workDateOf(now);
  const end = addDays(today, days);
  const people = await Staff.find({
    status: { $ne: 'terminated' },
    role: { $ne: 'admin' },
  })
    .select('name jobTitle department startDate')
    .populate('department', 'name')
    .lean();
  const ids = people.map((p) => p._id);
  const [profiles, hidden] = await Promise.all([
    EmployeeProfile.find({ staff: { $in: ids }, dateOfBirth: { $ne: null } })
      .select('staff dateOfBirth')
      .lean(),
    NotificationPreference.find({ staff: { $in: ids }, showBirthday: false })
      .select('staff')
      .lean(),
  ]);
  const noBirthday = new Set(hidden.map((h) => String(h.staff)));
  const dob = new Map(profiles.map((p) => [String(p.staff), p.dateOfBirth as Date]));
  const out: Celebration[] = [];
  for (const p of people) {
    const who = {
      _id: String(p._id),
      name: p.name,
      jobTitle: p.jobTitle ?? null,
      department: (p.department as { name?: string } | null)?.name ?? null,
    };
    const birth = dob.get(String(p._id));
    if (birth && !noBirthday.has(String(p._id))) {
      const { month, day } = monthDay(birth);
      const next = nextOccurrence(today, month, day);
      if (next.getTime() <= end.getTime()) {
        out.push({
          staff: who,
          kind: 'birthday',
          date: next,
          today: next.getTime() === today.getTime(),
        });
      }
    }
    if (p.startDate) {
      const { month, day } = monthDay(p.startDate);
      const next = nextOccurrence(today, month, day);
      const years = next.getUTCFullYear() - p.startDate.getUTCFullYear();
      if (years >= 1 && next.getTime() <= end.getTime()) {
        out.push({
          staff: who,
          kind: 'anniversary',
          date: next,
          years,
          today: next.getTime() === today.getTime(),
        });
      }
    }
  }
  return out.sort(
    (a, b) =>
      a.date.getTime() - b.date.getTime() || a.staff.name.localeCompare(b.staff.name),
  );
};

/** Daily: tell each person and their department about today's celebrations. */
export const sendCelebrationNotes = async (now = new Date()) => {
  const today = (await upcomingCelebrations(0, now)).filter((c) => c.today);
  let sent = 0;
  for (const c of today) {
    const person = await Staff.findById(c.staff._id).select('department').lean();
    const team = person?.department
      ? (
          await Staff.find({
            department: person.department,
            status: { $ne: 'terminated' },
            _id: { $ne: c.staff._id },
          })
            .select('_id')
            .lean()
        ).map((s) => s._id)
      : [];
    const first = c.staff.name.split(' ')[0];
    if (c.kind === 'birthday') {
      await notify([c.staff._id], {
        category: 'celebrations',
        title: `Happy birthday, ${first}!`,
        body: 'From everyone at StarTech One.',
      });
      await notify(team, {
        category: 'celebrations',
        title: `It’s ${c.staff.name}’s birthday today`,
        link: '/staff',
      });
    } else {
      const y = `${c.years} year${c.years === 1 ? '' : 's'}`;
      await notify([c.staff._id], {
        category: 'celebrations',
        title: `Happy ${y} at StarTech One, ${first}!`,
        body: 'Thank you for everything.',
      });
      await notify(team, {
        category: 'celebrations',
        title: `${c.staff.name} has been with us ${y} today`,
        link: '/staff',
      });
    }
    sent += 1;
  }
  return sent;
};

/** For the job key: today's Lagos date */
export const lagosDayKey = (now = new Date()) => {
  const p = lagosParts(now);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};
