import type { Sequelize } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import type { Exit } from './exit.model';
import type { ExitDateChangeRequest } from './exit-date-change-request.model';

export class ExitDateChangeService {
  constructor(
    private readonly database: Sequelize,
    private readonly exits: typeof Exit,
    private readonly requests: typeof ExitDateChangeRequest,
  ) {}

  async request({ exitId, lastWorkingDate, requestedBy }: { exitId: string; lastWorkingDate: string; requestedBy: number }) {
    return this.database.transaction(async (transaction) => {
      const exit = await this.exits.findByPk(exitId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!exit) {
        throw ApiError.notFound('Exit request not found');
      }
      if (exit.finalApprovalStatus !== 'approved') {
        throw ApiError.badRequest('Only an approved exit can have a date change requested');
      }
      const pending = await this.requests.findOne({ where: { exitId, requestStatus: 'PENDING_APPROVAL' }, transaction });
      if (pending) {
        throw ApiError.conflict('A date change is already awaiting approval');
      }
      const originalLastWorkingDate = new Date(exit.lastWorkingDate).toISOString().slice(0, 10);
      if (lastWorkingDate === originalLastWorkingDate) {
        throw ApiError.badRequest('Choose a different last working date');
      }
      return this.requests.create({ exitId, lastWorkingDate, originalLastWorkingDate, requestedBy }, { transaction });
    });
  }

  async reject({
    id,
    checkerId,
    checkerEmployeeId,
    comment,
  }: {
    id: number;
    checkerId: number;
    checkerEmployeeId?: number;
    comment: string | null | undefined;
  }) {
    const reason = ApprovalUtil.requireRejectionNote(comment);
    return this.database.transaction(async (transaction) => {
      const snapshot = await this.requests.findByPk(id, { transaction });
      if (!snapshot) {
        throw ApiError.notFound('Exit date change request not found');
      }
      const exit = await this.exits.findByPk(snapshot.exitId, { transaction, lock: transaction.LOCK.UPDATE });
      const request = await this.requests.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!exit || !request) {
        throw ApiError.notFound('Exit date change request not found');
      }
      if (request.requestStatus !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('Date change request already processed');
      }
      if (request.requestedBy === checkerId || (checkerEmployeeId && checkerEmployeeId === exit.employeeId)) {
        throw ApiError.forbidden('You cannot decide your own request or exit');
      }
      await request.update(
        { requestStatus: 'REJECTED', reviewedBy: checkerId, reviewerComment: reason, reviewedAt: new Date() },
        { transaction },
      );
      return request;
    });
  }
}
