import type { Request, RequestHandler, Response } from 'express';
import Announcement from '../models/Announcement.js';
import Department from '../models/Department.js';
import Feedback from '../models/Feedback.js';
import InboxItem from '../models/InboxItem.js';
import Survey from '../models/Survey.js';
import Ticket from '../models/Ticket.js';
import { AppError, respondWithError } from '../lib/errors.js';
import { applyPage, optionalPagination, withMeta } from '../lib/pagination.js';
import * as ann from '../services/announcementService.js';
import * as eng from '../services/engagementService.js';
import * as pol from '../services/policyService.js';
import * as tix from '../services/ticketService.js';
import {
  ALWAYS_IN_APP,
  CATEGORY_LABELS,
  preferencesFor,
  savePreferences,
} from '../services/notifyService.js';

/** Engagement and communication [3.7]. */
const id = (req: Request) => String(req.params.id);
const ok = (res: Response, body: object = {}, status = 200) =>
  res.status(status).json({ success: true, ...body });
const handle =
  (
    label: string,
    fn: (req: Request, res: Response) => Promise<unknown>,
  ): RequestHandler =>
  async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      respondWithError(res, error, label);
    }
  };

// ===================== notification centre =====================

export const inbox = handle('Inbox', async (req, res) => {
  const me = req.staff!.id;
  const filter = { staff: me, ...(req.query.unread === '1' ? { readAt: null } : {}) };
  const [items, unread] = await Promise.all([
    InboxItem.find(filter)
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(req.query.limit) || 30, 100))
      .lean(),
    InboxItem.countDocuments({ staff: me, readAt: null }),
  ]);
  ok(res, { items, unread });
});

export const unreadCount = handle('Unread count', async (req, res) => {
  ok(res, {
    unread: await InboxItem.countDocuments({ staff: req.staff!.id, readAt: null }),
  });
});

export const markInboxRead = handle('Mark read', async (req, res) => {
  const filter = {
    staff: req.staff!.id,
    readAt: null,
    ...(req.body.all ? {} : { _id: { $in: req.body.ids } }),
  };
  const r = await InboxItem.updateMany(filter, { readAt: new Date() });
  ok(res, { updated: r.modifiedCount });
});

export const getPreferences = handle('Notification preferences', async (req, res) => {
  ok(res, {
    ...(await preferencesFor(req.staff!.id)),
    labels: CATEGORY_LABELS,
    alwaysInApp: ALWAYS_IN_APP,
  });
});

export const putPreferences = handle(
  'Save notification preferences',
  async (req, res) => {
    ok(res, await savePreferences(req.staff!.id, req.body));
  },
);

// ===================== announcements =====================

const live = {
  status: 'published',
  $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
};

/** My feed: pinned first, then newest. */
export const myAnnouncements = handle('My announcements', async (req, res) => {
  const me = req.staff!.id;
  const list = await Announcement.find({ ...live, recipients: me })
    .select(
      'title body pinned requiresAck sender senderKind createdAt expiresAt reads acks',
    )
    .sort({ pinned: -1, createdAt: -1 })
    .limit(100)
    .lean();
  ok(res, {
    announcements: list.map(({ reads, acks, ...a }) => ({
      ...a,
      readAt: reads.find((r) => String(r.staff) === me)?.at ?? null,
      acknowledgedAt: acks.find((r) => String(r.staff) === me)?.at ?? null,
    })),
  });
});

export const getAnnouncement = handle('Get announcement', async (req, res) => {
  const a = await ann.announcementOr404(id(req));
  const me = req.staff!.id;
  const recipient = a.recipients.some((r) => String(r) === me);
  const stats = ann.canSeeStats(req, a);
  if (!recipient && !stats) throw new AppError('Announcement not found', 404);
  if (recipient) await ann.markRead(req, a._id);
  ok(res, {
    announcement: {
      _id: a._id,
      title: a.title,
      body: a.body,
      requiresAck: a.requiresAck,
      pinned: a.pinned,
      sender: a.sender,
      senderKind: a.senderKind,
      createdAt: a.createdAt,
      status: a.status,
      audience: a.audience,
      acknowledgedAt: a.acks.find((r) => String(r.staff) === me)?.at ?? null,
    },
    stats: stats ? await ann.statsFor(await ann.announcementOr404(a._id)) : null,
    recipient,
  });
});

/** HR: all; team leads: their own. */
export const manageAnnouncements = handle('Manage announcements', async (req, res) => {
  const filter = ann.canManageAll(req) ? {} : { 'sender.id': req.staff!.id };
  const list = await Announcement.find(filter)
    .select(
      'title audience departments roles requiresAck pinned status sender senderKind createdAt expiresAt recipients reads acks',
    )
    .populate('departments', 'name')
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  ok(res, {
    announcements: list.map(({ recipients, reads, acks, ...a }) => ({
      ...a,
      total: recipients.length,
      read: reads.length,
      acknowledged: acks.length,
    })),
  });
});

export const postAnnouncement = handle('Post announcement', async (req, res) => {
  ok(res, { announcement: await ann.publishAnnouncement(req, req.body) }, 201);
});
export const readAnnouncement = handle('Read announcement', async (req, res) => {
  await ann.markRead(req, id(req));
  ok(res);
});
export const acknowledgeAnnouncement = handle(
  'Acknowledge announcement',
  async (req, res) => {
    await ann.acknowledge(req, id(req));
    ok(res);
  },
);
export const withdrawAnnouncement = handle('Withdraw announcement', async (req, res) => {
  await ann.withdraw(req, id(req));
  ok(res);
});
export const remindAnnouncement = handle('Remind', async (req, res) => {
  ok(res, { people: await ann.remind(req, id(req)) });
});

/** Read rate per department over the announcements its members received. */
export const departmentReadRates = handle('Read rates', async (_req, res) => {
  const [departments, list] = await Promise.all([
    Department.find().select('name members').lean(),
    Announcement.find({ status: 'published' }).select('recipients reads').lean(),
  ]);
  ok(res, {
    data: departments.map((d) => {
      const members = new Set(d.members.map(String));
      let got = 0;
      let read = 0;
      let count = 0;
      for (const a of list) {
        const g = a.recipients.filter((r) => members.has(String(r))).length;
        if (!g) continue;
        count += 1;
        got += g;
        read += a.reads.filter((r) => members.has(String(r.staff))).length;
      }
      return {
        departmentId: d._id,
        departmentName: d.name,
        totalNotifications: count,
        readRate: got ? Math.round((read / got) * 100) : 0,
      };
    }),
  });
});

// ===================== policies =====================

export const myPolicies = handle('Policies', async (req, res) => {
  ok(res, { policies: await pol.policiesFor(req.staff!.id) });
});
export const policyFile = handle('Policy file', async (req, res) => {
  ok(res, { url: pol.policyLink(await pol.policyOr404(id(req))) });
});
export const acknowledgePolicy = handle('Acknowledge policy', async (req, res) => {
  await pol.acknowledgePolicy(req, id(req));
  ok(res);
});
export const policyReport = handle('Policy report', async (_req, res) => {
  ok(res, { policies: await pol.acknowledgementReport() });
});
export const createPolicy = handle('Publish policy', async (req, res) => {
  ok(res, { policy: await pol.createPolicy(req, req.body, req.file) }, 201);
});
export const newPolicyVersion = handle('New policy version', async (req, res) => {
  ok(res, { policy: await pol.newVersion(req, id(req), req.body, req.file) });
});
export const remindPolicy = handle('Remind about policy', async (req, res) => {
  ok(res, { people: await pol.remindPolicy(req, id(req)) });
});
export const archivePolicy = handle('Archive policy', async (req, res) => {
  await pol.archivePolicy(req, id(req));
  ok(res);
});

// ===================== help desk =====================

export const createTicket = handle('Create ticket', async (req, res) => {
  ok(res, { ticket: tix.presentTicket(req, await tix.createTicket(req, req.body)) }, 201);
});

export const myTickets = handle('My tickets', async (req, res) => {
  const list = await Ticket.find({ createdBy: req.staff!.id })
    .sort({ updatedAt: -1 })
    .lean();
  ok(res, { tickets: list.map((t) => tix.presentTicket(req, t)) });
});

export const getTicket = handle('Get ticket', async (req, res) => {
  const t = await tix.ticketOr404(id(req));
  if (!tix.canSee(req, t)) throw new AppError('Ticket not found', 404);
  await t.populate([
    { path: 'createdBy', select: 'name email' },
    { path: 'assignee', select: 'name' },
  ]);
  ok(res, { ticket: tix.presentTicket(req, t), canManage: tix.isAgent(req) });
});

export const addTicketMessage = handle('Reply to ticket', async (req, res) => {
  ok(res, {
    ticket: tix.presentTicket(req, await tix.addMessage(req, id(req), req.body)),
  });
});

export const closeTicket = handle('Close ticket', async (req, res) => {
  ok(res, { ticket: tix.presentTicket(req, await tix.closeOwn(req, id(req))) });
});

/** Agents: the queue, with filters. Open ones first by resolution deadline. */
export const ticketQueue = handle('Ticket queue', async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const filter: Record<string, unknown> = {};
  if (q.status === 'open' || !q.status)
    filter.status = { $in: ['open', 'in_progress', 'waiting'] };
  else if (q.status !== 'all') filter.status = q.status;
  if (q.assignee === 'me') filter.assignee = req.staff!.id;
  else if (q.assignee === 'none') filter.assignee = null;
  if (q.category) filter.category = q.category;
  if (q.priority) filter.priority = q.priority;
  if (q.overdue === '1') filter.resolveDueAt = { $lt: new Date() };
  const pagination = optionalPagination(req.query as Record<string, unknown>);
  const { items, meta } = await withMeta(
    pagination,
    () =>
      applyPage(
        Ticket.find(filter)
          .populate('createdBy', 'name email')
          .populate('assignee', 'name')
          .sort({ resolveDueAt: 1, createdAt: -1 }),
        pagination,
      ),
    () => Ticket.countDocuments(filter),
  );
  const counts = await Ticket.aggregate<{ _id: string; n: number }>([
    { $match: { status: { $in: ['open', 'in_progress', 'waiting'] } } },
    {
      $group: {
        _id: {
          $cond: [
            { $lt: ['$resolveDueAt', new Date()] },
            'overdue',
            { $ifNull: [{ $toString: '$assignee' }, 'none'] },
          ],
        },
        n: { $sum: 1 },
      },
    },
  ]);
  const me = req.staff!.id;
  ok(res, {
    tickets: items.map((t) => tix.presentTicket(req, t)),
    meta,
    summary: {
      open: counts.reduce((a, c) => a + c.n, 0),
      overdue: counts.find((c) => c._id === 'overdue')?.n ?? 0,
      unassigned: counts.find((c) => c._id === 'none')?.n ?? 0,
      mine: counts.find((c) => c._id === me)?.n ?? 0,
    },
  });
});

export const updateTicket = handle('Update ticket', async (req, res) => {
  ok(res, {
    ticket: tix.presentTicket(req, await tix.updateTicket(req, id(req), req.body)),
  });
});

export const ticketAgents = handle('Help desk agents', async (_req, res) => {
  ok(res, { agents: await tix.agents() });
});

// ===================== surveys =====================

export const mySurveys = handle('My surveys', async (req, res) => {
  ok(res, { surveys: await eng.mySurveys(req.staff!.id) });
});

export const getSurveyForMe = handle('Survey', async (req, res) => {
  const s = (await eng.mySurveys(req.staff!.id)).find((x) => String(x._id) === id(req));
  if (!s) throw new AppError('This survey is closed or not for you', 404);
  ok(res, { survey: s });
});

export const respondSurvey = handle('Answer survey', async (req, res) => {
  await eng.respond(req, id(req), req.body.answers);
  ok(res);
});

export const listSurveys = handle('Surveys', async (_req, res) => {
  const list = await Survey.find()
    .select(
      'title anonymous audience status opensAt closesAt recipients createdAt questions',
    )
    .sort({ createdAt: -1 })
    .lean();
  ok(res, {
    surveys: list.map(({ recipients, questions, ...s }) => ({
      ...s,
      invited: recipients.length,
      questionCount: questions.length,
    })),
  });
});
export const getSurveyAdmin = handle('Survey', async (req, res) => {
  ok(res, { survey: await eng.surveyOr404(id(req)) });
});
export const createSurvey = handle('Create survey', async (req, res) => {
  ok(res, { survey: await eng.createSurvey(req, req.body) }, 201);
});
export const updateSurvey = handle('Update survey', async (req, res) => {
  ok(res, { survey: await eng.updateDraft(req, id(req), req.body) });
});
export const openSurvey = handle('Open survey', async (req, res) => {
  ok(res, { survey: await eng.openSurvey(req, id(req)) });
});
export const closeSurvey = handle('Close survey', async (req, res) => {
  ok(res, { survey: await eng.closeSurvey(req, id(req)) });
});
export const surveyResults = handle('Survey results', async (req, res) => {
  ok(res, await eng.results(id(req)));
});

// ===================== anonymous feedback =====================

export const sendFeedback = handle('Send feedback', async (req, res) => {
  const { code } = await eng.sendFeedback(req.body);
  ok(res, { code }, 201);
});
export const lookupFeedback = handle('Feedback by code', async (req, res) => {
  ok(res, { feedback: await eng.feedbackByCode(req.body.code) });
});
export const senderReply = handle('Reply to HR', async (req, res) => {
  await eng.senderReply(req.body.code, req.body.message);
  ok(res, { feedback: await eng.feedbackByCode(req.body.code) });
});
export const listFeedback = handle('Feedback', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'active';
  const filter =
    status === 'all'
      ? {}
      : status === 'active'
        ? { status: { $ne: 'closed' } }
        : { status };
  ok(res, { feedback: await Feedback.find(filter).sort({ day: -1 }).limit(200).lean() });
});
export const replyFeedback = handle('Reply to feedback', async (req, res) => {
  ok(res, {
    feedback: await eng.hrReply(req, id(req), req.body.message, req.body.close),
  });
});

// ===================== celebrations =====================

export const celebrations = handle('Celebrations', async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 14, 0), 60);
  ok(res, { celebrations: await eng.upcomingCelebrations(days) });
});
