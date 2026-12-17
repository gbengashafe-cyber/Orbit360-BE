import type { ModelStatic, Sequelize } from 'sequelize';
import { z } from 'zod';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { User } from '../users/user.model';

// eslint-disable-next-line sonarjs/no-hardcoded-passwords
const dummyPasswordHash = '$2b$10$twP5ry04xIt2L2WVkngUBOhZ1IzrFxoTCOZDnZSOS9vYxk6CgWC2i';

type LoginMethod = 'LOCAL' | 'LDAP';

export class LoginAttemptService {
  private readonly maxFailedAttempts: number;

  constructor(
    private readonly db: Sequelize,
    private readonly users: ModelStatic<User>,
    private readonly auditLogs: ModelStatic<AuditLog>,
    private readonly verifyPassword: (password: string, hash: string) => Promise<boolean>,
    private readonly verifyDirectory: (email: string, password: string) => Promise<boolean>,
    maxFailedAttempts: number,
  ) {
    this.maxFailedAttempts = z.number().int().positive().parse(maxFailedAttempts);
  }

  readonly authenticate = async ({ email, password, method }: { email: string; password: string; method: LoginMethod }) => {
    const user = await this.users.findOne({
      where: { email },
      attributes: ['id', 'email', 'password', 'status', 'accessVersion'],
      raw: true,
    });
    const activeAccount = user && String(user.status) === 'ACTIVE';
    let authenticated = false;
    if (method === 'LOCAL') {
      authenticated = await this.verifyPassword(password, user?.password || dummyPasswordHash);
    } else if (activeAccount) {
      authenticated = await this.verifyDirectory(email, password);
    }
    const localPasswordMissing = method === 'LOCAL' && !user?.password;
    if (!user || !activeAccount) {
      return null;
    }
    if (!authenticated || localPasswordMissing) {
      await this.recordFailure({ userId: user.id, accessVersion: user.accessVersion });
      return null;
    }
    return { id: user.id, email: user.email, status: user.status, accessVersion: user.accessVersion };
  };

  private readonly recordFailure = async ({ userId, accessVersion }: { userId: number; accessVersion: number }) => {
    await this.db.transaction(async (transaction) => {
      const user = await this.users.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
      const accountChanged = !user || user.status !== 'ACTIVE' || user.accessVersion !== accessVersion;
      if (accountChanged) {
        return;
      }
      const failedLoginAttempts = user.failedLoginAttempts + 1;
      const mustLock = failedLoginAttempts >= this.maxFailedAttempts;
      await user.update(
        {
          failedLoginAttempts,
          ...(mustLock ? { status: 'LOCKED', accessVersion: user.accessVersion + 1 } : {}),
        },
        { transaction },
      );
      if (mustLock) {
        await this.auditLogs.create(
          {
            userId: user.id,
            action: 'UPDATE',
            entity: 'user',
            entityId: String(user.id),
            description: 'Account locked after failed sign-in attempts',
          },
          { transaction },
        );
      }
    });
  };
}
