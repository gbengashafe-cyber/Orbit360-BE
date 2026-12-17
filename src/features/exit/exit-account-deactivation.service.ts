import { Op, type Sequelize, type Transaction } from 'sequelize';
import type { AuditLog } from '../../audit-log/audit-log.model';
import type { User } from '../users/user.model';
import type { Exit } from './exit.model';
import type { logger as defaultLogger } from '../../utils/logger';

export class ExitAccountDeactivationService {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  constructor(
    private readonly database: Sequelize,
    private readonly exits: typeof Exit,
    private readonly users: typeof User,
    private readonly auditLogs: typeof AuditLog,
    private readonly logger: Pick<typeof defaultLogger, 'error'>,
  ) {}

  async deactivateUser(employeeId: number, transaction: Transaction) {
    const user = await this.users.findOne({ where: { employeeId }, transaction, lock: transaction.LOCK.UPDATE });
    if (!user) {
      return false;
    }
    if (user.status !== 'INACTIVE') {
      await user.update({ status: 'INACTIVE', accessVersion: user.accessVersion + 1 }, { transaction });
      await this.auditLogs.create(
        {
          userId: null,
          action: 'UPDATE',
          entity: 'user',
          entityId: String(user.id),
          description: 'Account deactivated after employee exit',
        },
        { transaction },
      );
    }
    return true;
  }

  async processExit(id: string, now = new Date()) {
    return this.database.transaction(async (transaction) => {
      const exit = await this.exits.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (
        !exit ||
        !exit.accountDeactivationDueAt ||
        exit.accountDeactivatedAt ||
        exit.accountDeactivationDueAt > now ||
        exit.finalApprovalStatus !== 'approved'
      ) {
        return;
      }
      if (await this.deactivateUser(exit.employeeId, transaction)) {
        await exit.update({ accountDeactivatedAt: now }, { transaction });
      }
    });
  }

  async processForUser(userId: number) {
    const user = await this.users.findByPk(userId, { attributes: ['employeeId'] });
    if (!user?.employeeId) {
      return;
    }
    const due = await this.exits.findAll({
      where: {
        employeeId: user.employeeId,
        finalApprovalStatus: 'approved',
        accountDeactivatedAt: null,
        accountDeactivationDueAt: { [Op.lte]: new Date() },
      },
      attributes: ['id'],
    });
    for (const exit of due) {
      await this.processExit(exit.id);
    }
  }

  async processDue() {
    const now = new Date();
    const horizon = new Date(now.getTime() + 30_000);
    const due = await this.exits.findAll({
      where: { finalApprovalStatus: 'approved', accountDeactivatedAt: null, accountDeactivationDueAt: { [Op.lte]: horizon } },
      attributes: ['id', 'accountDeactivationDueAt'],
      order: [['accountDeactivationDueAt', 'ASC']],
    });
    for (const exit of due) {
      const delay = exit.accountDeactivationDueAt!.getTime() - Date.now();
      if (delay <= 0) {
        await this.processExit(exit.id);
      } else if (!this.timers.has(exit.id)) {
        this.schedule(exit.id, exit.accountDeactivationDueAt!);
      }
    }
  }

  schedule(id: string, dueAt: Date) {
    const existing = this.timers.get(id);
    if (existing) {
      clearTimeout(existing);
    }
    const delay = dueAt.getTime() - Date.now();
    if (delay > 2_147_483_647) {
      return;
    }
    const timer = setTimeout(
      () => {
        this.timers.delete(id);
        void this.processExit(id).catch((error) => this.logger.error(`Exit account deactivation failed: ${error}`));
      },
      Math.max(delay, 0),
    );
    timer.unref();
    this.timers.set(id, timer);
  }

  stop() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
