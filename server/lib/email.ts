import { logger } from './logger.js';
import { env } from '../config/env.js';

/**
 * Outgoing email behind a provider interface. [D4]
 * - RESEND_API_KEY set  → sent through Resend's HTTP API.
 * - not set             → logged (not sent), so features that email can
 *   ship now and start delivering the moment the key is configured.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Files to attach (e.g. a payslip PDF) [3.4] */
  attachments?: Array<{ filename: string; content: Buffer }>;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

class LogProvider implements EmailProvider {
  readonly name = 'log';
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
    if (!env.isTest) {
      console.log(
        `📧 [email not sent: RESEND_API_KEY unset] to=${message.to} subject="${message.subject}"\n${message.text}`,
      );
    }
  }
}

class ResendProvider implements EmailProvider {
  readonly name = 'resend';

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.attachments?.length && {
          attachments: message.attachments.map((a) => ({
            filename: a.filename,
            content: a.content.toString('base64'),
          })),
        }),
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend error ${res.status}: ${await res.text()}`);
    }
  }
}

let provider: EmailProvider | undefined;

export const getEmailProvider = (): EmailProvider => {
  if (!provider) {
    const key = process.env.RESEND_API_KEY;
    provider = key
      ? new ResendProvider(
          key,
          process.env.EMAIL_FROM || 'StarTech Staff <no-reply@example.com>',
        )
      : new LogProvider();
  }
  return provider;
};

/**
 * Staging and drills: EMAIL_REDIRECT_TO sends every email to one inbox
 * instead of the real person, so a copy of real data never emails staff or
 * candidates [Phase 4].
 */
const redirected = (message: EmailMessage): EmailMessage => {
  const to = process.env.EMAIL_REDIRECT_TO?.trim();
  if (!to) return message;
  return { ...message, to, subject: `[test → ${message.to}] ${message.subject}` };
};

/** Send, never throw: email failures are logged so the request still succeeds. */
export const sendEmail = async (message: EmailMessage): Promise<boolean> => {
  try {
    await getEmailProvider().send(redirected(message));
    return true;
  } catch (error) {
    logger.error({ err: error, to: message.to }, 'Email send failed');
    return false;
  }
};

/** For tests: messages captured by the log provider. */
export const sentEmails = (): EmailMessage[] => {
  const p = getEmailProvider();
  return p instanceof LogProvider ? p.sent : [];
};
