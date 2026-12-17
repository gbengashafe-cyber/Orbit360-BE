import { Op, Transaction } from 'sequelize';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { NotificationService } from '../notifications/notification.service';
import { Payroll } from '../payroll/payroll.model';
import { PayrollBatch } from '../payroll/payroll-batch.model';
import { lockPayrollCompanies } from '../payroll/payroll-transfer.guard';
import { User } from '../users/user.model';
import { assertNoSubmittedMovement } from '../staff-movement/staff-movement.scope';
import { EmployeeChangeRequest } from './employee-change-request.model';
import { EmployeeDraft } from './employee-draft.model';
import { Employee } from './employee.model';
import { EmployeeSuspension, EmployeeSuspensionRequest } from './employee-suspension.model';

interface Terms {
  startDate: string;
  endDate: string | null;
  payPercentage: number;
}
type SuspensionInput =
  | (Terms & { requestType: 'CREATE' })
  | (Terms & { requestType: 'AMEND'; suspensionId: number })
  | { requestType: 'LIFT'; suspensionId: number; endDate: string }
  | { requestType: 'CANCEL'; suspensionId: number };

export class EmployeeSuspensionService {
  private static today(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  }

  private static async actor(userId: number, transaction?: Transaction) {
    const user = await User.findByPk(userId, { attributes: ['id', 'employeeId', 'status'], transaction });
    const actor =
      user?.employeeId && user.status === 'ACTIVE'
        ? await Employee.findByPk(user.employeeId, { attributes: ['id', 'companyId'], transaction })
        : null;
    if (!actor) {
      throw ApiError.forbidden('Suspension access is limited to your company');
    }
    return actor;
  }

  private static async authorize(userId: number, companyId: number, transaction?: Transaction) {
    const actor = await this.actor(userId, transaction);
    if (actor.companyId !== companyId) {
      throw ApiError.forbidden('Suspension access is limited to your company');
    }
    return actor;
  }

  static async assertNoScheduledSuspension(employeeId: number, transaction: Transaction) {
    const scheduled = await EmployeeSuspension.findOne({
      where: { employeeId, status: 'ACTIVE', statusAppliedAt: null },
      transaction,
    });
    if (scheduled) {
      throw ApiError.conflict('Employee changes are blocked until the approved suspension starts');
    }
  }

  static async assertNoOpenSuspension(employeeId: number, transaction: Transaction) {
    const open = await EmployeeSuspension.findOne({
      where: { employeeId, status: 'ACTIVE' },
      transaction,
      lock: transaction.LOCK.SHARE,
    });
    if (open) {
      throw ApiError.conflict('The suspension must be closed before the employee can transfer');
    }
  }

  private static async completedSuspensions(employeeId: number, transaction: Transaction, now = new Date()) {
    const records = await EmployeeSuspension.findAll({
      where: { employeeId, status: 'ACTIVE', statusAppliedAt: { [Op.ne]: null } },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const today = this.today(now);
    const ongoing = records.some((record) => !record.endDate || record.endDate >= today);
    if (ongoing) {
      throw ApiError.conflict('The suspension must end before HR reinstates the employee; request an early recall if needed');
    }
    return records;
  }

  static async assertReinstatementAllowed(employeeId: number, transaction: Transaction) {
    await this.completedSuspensions(employeeId, transaction);
  }

  static async closeForReinstatement(employeeId: number, transaction: Transaction, now = new Date()) {
    const records = await this.completedSuspensions(employeeId, transaction, now);
    for (const record of records) {
      await record.update({ status: 'CLOSED', version: record.version + 1 }, { transaction });
    }
  }

  private static async applyStatus(
    suspension: EmployeeSuspension,
    employee: Employee,
    transaction: Transaction,
    now: Date,
    advanceVersion = true,
  ) {
    if (suspension.status !== 'ACTIVE' || suspension.companyId !== employee.companyId) {
      return;
    }
    const today = this.today(now);
    if (
      !suspension.statusAppliedAt &&
      suspension.startDate <= today &&
      !['EXITED', 'CANCELLED', 'PENDING_APPROVAL'].includes(employee.status)
    ) {
      await employee.update({ status: 'SUSPENDED' }, { transaction });
      await suspension.update({ statusAppliedAt: now, version: suspension.version + Number(advanceVersion) }, { transaction });
    }
    if (suspension.endedRequestId && suspension.statusAppliedAt && suspension.endDate && suspension.endDate < today) {
      const laterSuspension = await EmployeeSuspension.findOne({
        where: {
          employeeId: employee.id,
          companyId: employee.companyId,
          status: 'ACTIVE',
          id: { [Op.ne]: suspension.id },
          startDate: { [Op.gt]: suspension.endDate, [Op.lte]: today },
        },
        attributes: ['id'],
        transaction,
        lock: transaction.LOCK.SHARE,
      });
      const reinstateEmployee = !laterSuspension && employee.status === 'SUSPENDED';
      await suspension.update({ status: 'CLOSED', version: suspension.version + Number(advanceVersion) }, { transaction });
      if (reinstateEmployee) {
        await employee.update({ status: 'ACTIVE' }, { transaction });
        await this.closeForReinstatement(employee.id, transaction, now);
      }
    }
  }

  static async processDue(now = new Date()) {
    const today = this.today(now);
    const due = await EmployeeSuspension.findAll({
      where: {
        status: 'ACTIVE',
        [Op.or]: [
          { statusAppliedAt: null, startDate: { [Op.lte]: today } },
          { endedRequestId: { [Op.ne]: null }, endDate: { [Op.lt]: today } },
        ],
      },
      attributes: ['id', 'employeeId'],
    });
    for (const item of due) {
      await db.transaction(async (transaction) => {
        const employee = await Employee.findByPk(item.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
        const suspension = await EmployeeSuspension.findByPk(item.id, { transaction, lock: transaction.LOCK.UPDATE });
        if (employee && suspension) {
          await this.applyStatus(suspension, employee, transaction, now);
        }
      });
    }
  }

  private static validateTerms(
    employee: Employee,
    type: SuspensionInput['requestType'],
    terms: Terms,
    suspension: EmployeeSuspension | null,
  ) {
    if (employee.status === 'PENDING_APPROVAL') {
      throw ApiError.conflict('Employee maintenance must be decided before changing suspension terms');
    }
    if (type !== 'CANCEL' && ['EXITED', 'CANCELLED'].includes(employee.status)) {
      throw ApiError.conflict('An exited or cancelled employee cannot be suspended');
    }
    if (!Number.isInteger(terms.payPercentage) || terms.payPercentage < 0 || terms.payPercentage > 100) {
      throw ApiError.badRequest('Pay percentage must be a whole number from 0 to 100');
    }
    if (terms.endDate && terms.endDate < terms.startDate) {
      throw ApiError.badRequest('The end date cannot be before the start date');
    }
    if (suspension && suspension.status !== 'ACTIVE') {
      throw ApiError.conflict('A closed or cancelled suspension cannot be changed');
    }
    if (type === 'CANCEL' && (!suspension || suspension.statusAppliedAt || suspension.startDate <= this.today())) {
      throw ApiError.conflict('A suspension can only be cancelled before it starts');
    }
    if (
      type === 'LIFT' &&
      (!suspension ||
        !suspension.statusAppliedAt ||
        employee.status !== 'SUSPENDED' ||
        !terms.endDate ||
        (suspension.endDate && terms.endDate >= suspension.endDate))
    ) {
      throw ApiError.conflict('A recall must end an active suspension before its scheduled end date');
    }
  }

  private static async validate(
    employee: Employee,
    type: SuspensionInput['requestType'],
    terms: Terms,
    suspension: EmployeeSuspension | null,
    transaction: Transaction,
  ) {
    this.validateTerms(employee, type, terms, suspension);
    if (type === 'CANCEL') {
      return;
    }
    const overlapping = await EmployeeSuspension.findOne({
      where: {
        employeeId: employee.id,
        status: { [Op.ne]: 'CANCELLED' },
        ...(suspension ? { id: { [Op.ne]: suspension.id } } : {}),
        [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: terms.startDate } }],
        ...(terms.endDate ? { startDate: { [Op.lte]: terms.endDate } } : {}),
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (overlapping) {
      throw ApiError.conflict('Suspension dates overlap an existing suspension');
    }
  }

  private static async paidPeriods(
    employeeId: number,
    companyId: number,
    terms: Terms,
    previous: EmployeeSuspension | null,
    transaction: Transaction,
  ) {
    const start = previous && previous.startDate < terms.startDate ? previous.startDate : terms.startDate;
    let end = terms.endDate;
    if (previous && (!previous.endDate || !terms.endDate)) {
      end = null;
    } else if (previous?.endDate && terms.endDate && previous.endDate > terms.endDate) {
      end = previous.endDate;
    }
    const where = {
      companyId,
      status: 'PAID',
      payPeriod: { [Op.gte]: start.slice(0, 7), ...(end ? { [Op.lte]: end.slice(0, 7) } : {}) },
    };
    const batches = await PayrollBatch.findAll({
      where,
      attributes: ['payPeriod'],
      include: [{ model: Payroll, as: 'items', attributes: [], required: true, where: { employeeId } }],
      transaction,
    });
    return [...new Set(batches.map((batch) => batch.payPeriod))];
  }

  static async submit(employeeId: number, makerId: number, input: SuspensionInput) {
    return db.transaction(async (transaction) => {
      await assertNoSubmittedMovement(employeeId, transaction);
      const employee = await Employee.findByPk(employeeId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!employee) {
        throw ApiError.notFound('Employee not found');
      }
      await this.authorize(makerId, employee.companyId, transaction);
      if (input.requestType === 'CREATE') {
        await this.assertNoScheduledSuspension(employeeId, transaction);
      }
      const pending = await EmployeeChangeRequest.findOne({ where: { employeeId, status: 'PENDING_APPROVAL' }, transaction });
      if (pending) {
        throw ApiError.conflict('An employee maintenance request is already pending');
      }
      const suspension =
        input.requestType === 'CREATE'
          ? null
          : await EmployeeSuspension.findOne({
              where: { id: input.suspensionId, employeeId },
              transaction,
              lock: transaction.LOCK.UPDATE,
            });
      if (input.requestType !== 'CREATE' && !suspension) {
        throw ApiError.notFound('Suspension not found');
      }
      if (suspension && suspension.companyId !== employee.companyId) {
        throw ApiError.forbidden('Suspension access is limited to your company');
      }
      const terms: Terms =
        input.requestType === 'CREATE' || input.requestType === 'AMEND'
          ? { startDate: input.startDate, endDate: input.endDate, payPercentage: input.payPercentage }
          : {
              startDate: suspension!.startDate,
              endDate: input.requestType === 'LIFT' ? input.endDate : (suspension!.endDate ?? null),
              payPercentage: suspension!.payPercentage,
            };
      await this.validate(employee, input.requestType, terms, suspension, transaction);
      const paidPeriods = await this.paidPeriods(employeeId, employee.companyId, terms, suspension, transaction);
      const request = await EmployeeChangeRequest.create(
        { employeeId, requestedBy: makerId, actionType: 'UPDATE' },
        { transaction },
      );
      await EmployeeDraft.create(
        { ...employee.get({ plain: true }), id: undefined, requestId: request.id, previousStatus: employee.status },
        { transaction },
      );
      await EmployeeSuspensionRequest.create(
        {
          requestId: request.id,
          companyId: employee.companyId,
          suspensionId: suspension?.id ?? null,
          requestType: input.requestType,
          baseVersion: suspension?.version ?? null,
          ...terms,
          paidPeriods,
        },
        { transaction },
      );
      NotificationService.notifyAfterCommit(transaction, 'EMPLOYEE_MANAGEMENT_AUTHORIZATION', {
        recordId: request.id,
        employeeId,
        userId: makerId,
      });
      return request;
    });
  }

  private static async applyDecision(
    change: EmployeeSuspensionRequest,
    employee: Employee,
    suspension: EmployeeSuspension | null,
    requestId: number,
    transaction: Transaction,
  ) {
    if (!change.startDate || change.payPercentage == null) {
      throw ApiError.badRequest('Suspension terms are incomplete');
    }
    const terms = { startDate: change.startDate, endDate: change.endDate ?? null, payPercentage: change.payPercentage };
    await this.validate(employee, change.requestType, terms, suspension, transaction);
    const paidPeriods = await this.paidPeriods(employee.id, change.companyId, terms, suspension, transaction);
    if (suspension) {
      await suspension.update(
        {
          ...terms,
          status: change.requestType === 'CANCEL' ? 'CANCELLED' : 'ACTIVE',
          version: suspension.version + 1,
          ...(change.requestType === 'LIFT' ? { endedRequestId: requestId } : {}),
        },
        { transaction },
      );
      await this.applyStatus(suspension, employee, transaction, new Date(), false);
    } else {
      const created = await EmployeeSuspension.create(
        { employeeId: employee.id, companyId: change.companyId, ...terms, createdRequestId: requestId },
        { transaction },
      );
      await this.applyStatus(created, employee, transaction, new Date(), false);
      await change.update({ suspensionId: created.id }, { transaction });
    }
    await change.update({ paidPeriods }, { transaction });
  }

  static async decide(requestId: number, checkerId: number, approved: boolean, comment: string | null) {
    const note = approved ? comment : ApprovalUtil.requireRejectionNote(comment);
    const result = await db.transaction(async (transaction) => {
      const request = await EmployeeChangeRequest.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!request || request.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('Employee request already processed');
      }
      if (request.requestedBy === checkerId) {
        throw ApiError.badRequest('Maker-Checker violation: You cannot approve/reject your own request.');
      }
      const change = await EmployeeSuspensionRequest.findOne({
        where: { requestId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!change || change.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('Suspension request already processed');
      }
      const before = await Employee.findByPk(request.employeeId, { attributes: ['companyId'], transaction });
      if (!before) {
        throw ApiError.notFound('Employee not found');
      }
      await lockPayrollCompanies([before.companyId, change.companyId], transaction);
      const employee = await Employee.findByPk(request.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!employee || employee.companyId !== before.companyId) {
        throw ApiError.conflict('Employee company changed; retry the decision');
      }
      const actor = await this.authorize(checkerId, change.companyId, transaction);
      if (actor.id === employee.id) {
        throw ApiError.forbidden('Employees cannot review their own suspension');
      }
      const suspension = change.suspensionId
        ? await EmployeeSuspension.findOne({
            where: { id: change.suspensionId, employeeId: employee.id },
            transaction,
            lock: transaction.LOCK.UPDATE,
          })
        : null;
      if (
        approved &&
        (employee.companyId !== change.companyId ||
          (change.suspensionId && (!suspension || suspension.version !== change.baseVersion)))
      ) {
        await change.update({ status: 'STALE' }, { transaction });
        await request.update({ status: 'STALE', reviewedBy: checkerId }, { transaction });
        return { stale: true };
      }
      if (approved) {
        await this.applyDecision(change, employee, suspension, requestId, transaction);
      }
      await change.update({ status: approved ? 'APPROVED' : 'REJECTED' }, { transaction });
      const [updated] = await EmployeeChangeRequest.update(
        { status: approved ? 'APPROVED' : 'REJECTED', reviewedBy: checkerId, reviewerComment: note || 'Approved by checker' },
        { where: { id: requestId, status: 'PENDING_APPROVAL' }, transaction },
      );
      if (!updated) {
        throw ApiError.conflict('Employee request already processed');
      }
      NotificationService.notifyAfterCommit(
        transaction,
        approved ? 'EMPLOYEE_MANAGEMENT_APPROVED' : 'EMPLOYEE_MANAGEMENT_REJECTED',
        { recordId: requestId, userId: request.requestedBy },
      );
      return { stale: false };
    });
    if (result.stale) {
      throw ApiError.conflict('Suspension changed since this request was submitted; request marked stale');
    }
  }

  static async list(employeeId: number, userId: number) {
    const employee = await Employee.findByPk(employeeId, { attributes: ['id', 'companyId'] });
    if (!employee) {
      throw ApiError.notFound('Employee not found');
    }
    const actor = await this.actor(userId);
    return EmployeeSuspension.findAll({
      where: { employeeId, companyId: actor.companyId },
      attributes: ['id', 'companyId', 'startDate', 'endDate', 'payPercentage', 'status', 'version'],
      order: [
        ['startDate', 'DESC'],
        ['id', 'DESC'],
      ],
    });
  }
}
