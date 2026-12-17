import { createHash, randomBytes } from 'node:crypto';
import type { ModelStatic, Sequelize, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import type { User } from '../users/user.model';
import type { PasswordSetupToken } from './password-setup-token.model';

const TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

interface PasswordSetupMail {
  to: string;
  subject: string;
  body: string;
}

export class PasswordSetupService {
  constructor(
    private readonly db: Sequelize,
    private readonly users: ModelStatic<User>,
    private readonly tokens: ModelStatic<PasswordSetupToken>,
    private readonly hashPassword: (password: string) => Promise<string>,
    private readonly validatePassword: (password: string) => { strong: boolean; errors: string[] },
    private readonly sendMail: (mail: PasswordSetupMail) => Promise<boolean>,
    private readonly frontendUrl: string,
  ) {}

  readonly issue = async ({ userId, email, transaction }: { userId: number; email: string; transaction: Transaction }) => {
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS);
    const existing = await this.tokens.findOne({ where: { userId }, transaction, lock: transaction.LOCK.UPDATE });
    if (existing) {
      await existing.update({ email, tokenHash, expiresAt, usedAt: null }, { transaction });
    } else {
      await this.tokens.create({ userId, email, tokenHash, expiresAt }, { transaction });
    }
    return token;
  };

  readonly deliver = async ({ email, token }: { email: string; token: string }) => {
    const setupUrl = new URL('/setup-password', this.frontendUrl);
    setupUrl.hash = new URLSearchParams({ token }).toString();
    return this.sendMail({
      to: email,
      subject: 'Set or reset your Orbit360 password',
      body: `<p><a href="${setupUrl.toString()}">Set or reset your password</a>.</p><p>This link can be used once and expires after 24 hours.</p>`,
    });
  };

  readonly request = async (email: string) => {
    const result = await this.db.transaction(async (transaction) => {
      const user = await this.users.findOne({ where: { email }, transaction, lock: transaction.LOCK.UPDATE });
      const accountCannotSetPassword = !user || user.status !== 'ACTIVE';
      if (accountCannotSetPassword) {
        return null;
      }
      const existing = await this.tokens.findOne({ where: { userId: user.id }, transaction, lock: transaction.LOCK.UPDATE });
      const recentlySent = existing && Date.now() - new Date(existing.updatedAt).getTime() < RESEND_COOLDOWN_MS;
      if (recentlySent) {
        return null;
      }
      const token = await this.issue({ userId: user.id, email: user.email, transaction });
      return { email: user.email, token };
    });
    if (result) {
      await this.deliver(result);
    }
  };

  readonly complete = async ({ token, password }: { token: string; password: string }) => {
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw ApiError.badRequest('The password setup link is invalid or expired');
    }
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw ApiError.badRequest('The password must be no more than 72 bytes');
    }
    const validation = this.validatePassword(password);
    if (!validation.strong) {
      throw ApiError.badRequest(validation.errors.join(' '));
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const passwordHash = await this.hashPassword(password);
    await this.db.transaction(async (transaction) => {
      const candidate = await this.tokens.findOne({ where: { tokenHash }, attributes: ['userId'], transaction });
      if (!candidate) {
        throw ApiError.badRequest('The password setup link is invalid or expired');
      }
      const user = await this.users.findByPk(candidate.userId, { transaction, lock: transaction.LOCK.UPDATE });
      const setup = await this.tokens.findOne({ where: { tokenHash }, transaction, lock: transaction.LOCK.UPDATE });
      const invalidSetup = !setup || setup.usedAt || setup.expiresAt.getTime() <= Date.now() || setup.email !== user?.email;
      const accountCannotSetPassword = !user || user.status !== 'ACTIVE';
      if (accountCannotSetPassword || invalidSetup) {
        throw ApiError.badRequest('The password setup link is invalid or expired');
      }
      await user.update({ password: passwordHash, accessVersion: user.accessVersion + 1 }, { transaction });
      await setup.update({ usedAt: new Date() }, { transaction });
    });
  };
}
