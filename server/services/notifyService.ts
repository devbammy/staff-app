import InboxItem, { CATEGORIES, type Category } from '../models/InboxItem.js';
import NotificationPreference from '../models/NotificationPreference.js';
import Staff from '../models/Staff.js';
import { sendEmail } from '../lib/email.js';
import { logger } from '../lib/logger.js';
import type { Id } from '../types/common.js';

/**
 * The notification centre [3.7]. `notify()` is how the app tells people
 * things: an in-app item (the bell) and/or an email, per category, as
 * each person chose. Work waiting for you ("approvals") always shows in
 * the app; only its email can be turned off.
 *
 * Not for messages that must always arrive by email (password links,
 * invitations, payslip PDFs, candidates): those call sendEmail directly.
 */
export type Channels = { inApp: boolean; email: boolean };

export const DEFAULT_CHANNELS: Record<Category, Channels> = {
  approvals: { inApp: true, email: true },
  announcements: { inApp: true, email: true },
  leave: { inApp: true, email: true },
  pay: { inApp: true, email: true },
  performance: { inApp: true, email: true },
  hiring: { inApp: true, email: true },
  helpdesk: { inApp: true, email: true },
  policies: { inApp: true, email: true },
  celebrations: { inApp: true, email: false },
};

/** Categories whose in-app item can't be switched off */
export const ALWAYS_IN_APP: Category[] = ['approvals'];

export const CATEGORY_LABELS: Record<Category, string> = {
  approvals: 'Things waiting for you',
  announcements: 'Announcements',
  leave: 'Leave',
  pay: 'Pay',
  performance: 'Reviews and goals',
  hiring: 'Hiring and interviews',
  helpdesk: 'Help desk',
  policies: 'Policies',
  celebrations: 'Birthdays and anniversaries',
};

/** A person's effective channels for every category. */
export const preferencesFor = async (staffId: Id) => {
  const doc = await NotificationPreference.findOne({ staff: staffId }).lean();
  const stored = (doc?.channels ?? {}) as Partial<Record<Category, Channels>>;
  const channels = Object.fromEntries(
    CATEGORIES.map((c) => {
      const v = { ...DEFAULT_CHANNELS[c], ...(stored[c] ?? {}) };
      if (ALWAYS_IN_APP.includes(c)) v.inApp = true;
      return [c, v];
    }),
  ) as Record<Category, Channels>;
  return { channels, showBirthday: doc?.showBirthday ?? true };
};

export const savePreferences = async (
  staffId: Id,
  input: {
    channels?: Partial<Record<Category, Partial<Channels>>>;
    showBirthday?: boolean;
  },
) => {
  const current = await preferencesFor(staffId);
  const channels = { ...current.channels };
  for (const [c, v] of Object.entries(input.channels ?? {}) as Array<
    [Category, Partial<Channels>]
  >) {
    channels[c] = { ...channels[c], ...v };
    if (ALWAYS_IN_APP.includes(c)) channels[c].inApp = true;
  }
  await NotificationPreference.updateOne(
    { staff: staffId },
    { $set: { channels, showBirthday: input.showBirthday ?? current.showBirthday } },
    { upsert: true },
  );
  return preferencesFor(staffId);
};

export interface NotifyInput {
  category: Category;
  title: string;
  body?: string;
  /** In-app path, e.g. `/staff/leave` */
  link?: string;
  /** Override the email text (defaults to title, body and link) */
  emailSubject?: string;
  emailText?: string;
  /** Only the bell: an email with the real thing is sent separately */
  inAppOnly?: boolean;
}

const appUrl = () => (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');

/**
 * Tell these people something. Never throws: a notification failing must
 * not undo the work that caused it.
 */
export const notify = async (recipients: Id[], input: NotifyInput) => {
  const ids = [...new Set(recipients.filter(Boolean).map(String))];
  if (!ids.length) return { inApp: 0, email: 0 };
  try {
    const [people, prefs] = await Promise.all([
      Staff.find({ _id: { $in: ids }, status: { $ne: 'terminated' } })
        .select('name email')
        .lean(),
      NotificationPreference.find({ staff: { $in: ids } }).lean(),
    ]);
    const byStaff = new Map(
      prefs.map((p) => [
        String(p.staff),
        p.channels as Partial<Record<Category, Channels>>,
      ]),
    );
    const channelsOf = (id: string) => {
      const v = {
        ...DEFAULT_CHANNELS[input.category],
        ...(byStaff.get(id)?.[input.category] ?? {}),
      };
      if (ALWAYS_IN_APP.includes(input.category)) v.inApp = true;
      return v;
    };
    const inApp = people.filter((p) => channelsOf(String(p._id)).inApp);
    if (inApp.length) {
      await InboxItem.insertMany(
        inApp.map((p) => ({
          staff: p._id,
          category: input.category,
          title: input.title,
          body: input.body,
          link: input.link,
        })),
      );
    }
    const byEmail = input.inAppOnly
      ? []
      : people.filter((p) => channelsOf(String(p._id)).email);
    for (const p of byEmail) {
      void sendEmail({
        to: p.email,
        subject: input.emailSubject ?? input.title,
        text:
          input.emailText ??
          `Hello ${p.name.split(' ')[0]},\n\n${input.title}${input.body ? `\n\n${input.body}` : ''}${
            input.link ? `\n\nOpen it in StarTech Staff: ${appUrl()}${input.link}` : ''
          }\n\nYou can change which emails you get under Profile → Notifications.\n\nStarTech Staff`,
      });
    }
    return { inApp: inApp.length, email: byEmail.length };
  } catch (err) {
    logger.error({ err, category: input.category }, 'Notify failed');
    return { inApp: 0, email: 0 };
  }
};

/** Staff with any of these admin permissions' roles (for "tell HR"). */
export const staffWithAdminRoles = async (
  roles: Array<'super_admin' | 'hr_admin' | 'finance'>,
) =>
  (
    await Staff.find({ adminRole: { $in: roles }, status: { $ne: 'terminated' } })
      .select('_id')
      .lean()
  ).map((s) => String(s._id));
