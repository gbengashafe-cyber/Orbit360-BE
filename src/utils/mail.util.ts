import config from 'config';
import path from 'node:path';
import { createTransport } from 'nodemailer';
import hbs from 'nodemailer-express-handlebars';
import type Mail from 'nodemailer/lib/mailer';
import type SMTPPool from 'nodemailer/lib/smtp-pool';
import { env } from '../config/env';
import { logger } from './logger';

const mailSender = config.get<string>('mail.mailSender');

const transportOptions: SMTPPool.Options = {
  host: config.get<string>('mail.server'),
  port: config.get<number>('mail.serverPort'),
  secure: false,
  requireTLS: true,
  auth: {
    user: env.MAIL_USERNAME,
    pass: env.MAIL_PASSWORD,
  },
  tls: {
    rejectUnauthorized: true,
  },
  pool: true,
  maxConnections: 5,
};

const transporter = createTransport(transportOptions);

transporter.use(
  'compile',
  hbs({
    viewEngine: {
      extname: '.hbs',
      layoutsDir: path.resolve('./src/views/email/layouts'),
      partialsDir: path.resolve('./src/views/email/partials'),
    },
    viewPath: path.resolve('./src/views/email'),
    extName: '.hbs',
  }),
);

export interface MailOptions {
  from?: string;
  to: string[] | string;
  subject: string;
  body: string;
  attachments?: Mail.Attachment[];
}

export interface MailWithTemplateOptions {
  from?: string;
  to: string[] | string;
  subject: string;
  template: string;
  context: Record<string, unknown>;
  attachments?: Mail.Attachment[];
}

// Fields read by nodemailer-express-handlebars, which the base
// Mail.Options type doesn't know about.
type TemplateMailOptions = Mail.Options & {
  template: string;
  context: Record<string, unknown>;
};

const deliver = async (mail: Mail.Options): Promise<boolean> => {
  try {
    const info = await transporter.sendMail(mail);
    logger.info(`Mail sent successfully. response: ${info.response}`);
    return true;
  } catch (error: unknown) {
    const err = error as { message?: string; code?: string; command?: string };
    logger.error({
      message: 'Mail sending failed.',
      error: err?.message ?? error,
      code: err?.code,
      command: err?.command,
    });
    return false;
  }
};

export class MailUtil {
  static readonly sendMail = async ({ from = mailSender, to, subject, body, attachments = [] }: MailOptions) => {
    return deliver({ from, to, subject, html: body, attachments });
  };

  static readonly sendMailWithTemplate = async ({
    from = mailSender,
    to,
    subject,
    template,
    context,
    attachments = [],
  }: MailWithTemplateOptions) => {
    const mail: TemplateMailOptions = {
      from,
      to,
      subject,
      template,
      context,
      attachments,
    };
    return deliver(mail);
  };
}
