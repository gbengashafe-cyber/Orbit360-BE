import { NotificationService } from '../notifications/notification.service';
import { NextFunction, Request, Response } from 'express';
import z from 'zod';
import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { ApprovalUtil } from '../../utils/approval.util';
import { ApiResponse } from '../../utils/api-response';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { PayrollBatch } from './payroll-batch.model';
import { Payroll } from './payroll.model';
import { PayrollRepository } from './payroll.repository';
import { PayrollService } from './payroll.service';
import { PayPeriod } from './payroll.utils';
import { payrollIdParamSchema } from './payroll.validators';

export class PayrollController {
  currentPeriod = new Date(new Date().setDate(1));

  static readonly getBatchByPeriod = async (req: Request, res: Response) => {
    const { payPeriod, companyId } = req.params as unknown as { payPeriod: PayPeriod; companyId: number };

    const batch = await PayrollRepository.payPeriodExist({ payPeriod, companyId });

    res.json(ApiResponse({ data: batch ?? {} }));
  };

  static async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const { page, rows } = req.pagination;
      const offset = (page - 1) * rows;

      const { count, rows: payrolls } = await Payroll.findAndCountAll({
        limit: rows,
        offset,
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
        order: [['createdAt', 'DESC']],
      });

      res.json(
        ApiResponse({
          data: payrolls,
          message: 'Payroll record(s) fetched successfully',
          pagination: {
            total: count,
            page,
            rows,
            pages: Math.ceil(count / rows),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching payrolls: ${error}`);
      next(error);
    }
  }

  static async getByEmployee(req: Request, res: Response, next: NextFunction) {
    try {
      const { employeeId } = req.params;
      const { page, rows } = req.pagination;

      const { count, rows: payrolls } = await PayrollRepository.getByEmployee({
        employeeId,
        rows,
        page,
        filters: req.parsedQuery,
      });

      res.json(
        ApiResponse({
          data: payrolls,
          message: 'Payroll record(s) fetched successfully',
          pagination: {
            total: count,
            page,
            rows,
            pages: Math.ceil(count / rows),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching employee payroll: ${error}`);
      next(error);
    }
  }

  static async getById(req: Request, res: Response) {
    const { id } = payrollIdParamSchema.parse(req.params);
    const payroll = await Payroll.findByPk(id, {
      include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
    });

    if (!payroll) {
      throw ApiError.notFound('Payroll record not found');
    }

    res.json(ApiResponse({ data: payroll, message: 'Payroll record fetched successfully' }));
  }

  static async getByPayPeriod(req: Request, res: Response) {
    const { payPeriod, companyId } = req.params;
    const { page, rows } = req.pagination;

    const {
      count,
      rows: payroll,
      totalGrossPay,
      totalNetPay,
    } = await PayrollRepository.readByPayPeriod({
      companyId: Number(companyId),
      filters: { payPeriod, companyId },
      page,
      rows,
    });

    res.json(
      ApiResponse({
        data: payroll,
        message: 'Payroll record(s) fetched successfully',
        pagination: { total: count, page, pages: Math.ceil(count / rows), rows },
        meta: { totalGrossPay, totalNetPay },
      }),
    );
  }

  static readonly generate = async (req: Request, res: Response, next: NextFunction) => {
    const { payPeriod, companyId } = req.body._validated?.payroll as { payPeriod: PayPeriod; companyId: number };
    const overwrite = req.parsedQuery?.overwrite === 'true';

    try {
      if (!req.user?.id) {
        throw ApiError.badRequest('Maker ID is required.');
      }

      if (!payPeriod) {
        throw ApiError.badRequest('Pay period is required.');
      }
      const result = await PayrollService.generateBatch({ payPeriod, makerId: req.user.id, overwrite, companyId });

      res.status(201).json(ApiResponse({ data: { id: result.id }, message: 'Payroll generated successfully' }));
    } catch (error) {
      next(error);
    }
  };

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const payroll = await Payroll.create(Object.assign(req.body.validated.payroll, { status: 'pending' }));

      const createdPayroll = await Payroll.findByPk(payroll.id, {
        include: [{ model: Employee, as: 'employee', attributes: ['employeeId', 'firstName', 'lastName', 'email'] }],
      });

      res.status(201).json(ApiResponse({ data: createdPayroll, message: 'Payroll created successfully' }));
    } catch (error) {
      logger.error(`Error creating payroll: ${error}`);
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = payrollIdParamSchema.parse(req.params);
      const { basicSalary } = req.body;

      const payroll = await Payroll.findByPk(id);

      if (!payroll) {
        throw ApiError.notFound('Payroll record not found');
      }

      await payroll.update({
        basicSalary,
      });

      const updatedPayroll = await Payroll.findByPk(id, {
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
      });

      res.json(ApiResponse({ data: updatedPayroll, message: 'Payroll updated successfully' }));
    } catch (error) {
      logger.error(`Error updating payroll: ${error}`);
      next(error);
    }
  }

  static async approve(req: Request, res: Response) {
    return PayrollController.approveWithComment(req, res, ApprovalUtil.parseComment(req.body, 'APPROVED'));
  }

  static async reject(req: Request, res: Response) {
    return PayrollController.rejectWithComment(req, res, ApprovalUtil.parseComment(req.body, 'REJECTED')!);
  }

  private static async approveWithComment(req: Request, res: Response, comment: string | null) {
    const checkerId = req.user?.id;

    const { id } = payrollIdParamSchema.parse(req.params);

    const approverNote = comment ?? '';

    if (!checkerId) {
      throw ApiError.forbidden('Checker ID is not provided');
    }

    const result = await PayrollService.approveBatch({ id, checkerId, approverNote });
    res.json(ApiResponse({ data: result, message: 'Payroll marked as approved' }));
  }

  private static async rejectWithComment(req: Request, res: Response, approverNote: string) {
    const { id } = payrollIdParamSchema.parse(req.params);

    const checkerId = req.user?.id;

    if (!checkerId) {
      throw ApiError.forbidden('Checker ID is not provided');
    }

    const result = await PayrollService.rejectBatch({ id, checkerId, approverNote });
    res.json(ApiResponse({ data: { id: result }, message: 'Payroll marked as rejected' }));
  }

  static readonly queueForOverride = async (req: Request, res: Response) => {
    const { id } = payrollIdParamSchema.parse(req.params);

    const payrollBatch = await PayrollBatch.findByPk(id);

    if (!payrollBatch) {
      throw ApiError.notFound('Payroll batch record not found');
    }

    await db.transaction(async (t) => {
      if (payrollBatch.status === 'PENDING_OVERRIDE_APPROVAL') return;
      const [updated] = await PayrollBatch.update(
        { status: 'PENDING_OVERRIDE_APPROVAL' },
        {
          where: { id, status: payrollBatch.status },
          transaction: t,
        },
      );
      if (!updated) throw ApiError.conflict('Payroll batch status changed.');

      const requesterId = req.user?.id as number;
      const audit = await AuditLog.create(
        {
          userId: requesterId,
          action: 'UPDATE',
          entity: 'Payroll',
          entityId: String(id),
          description: 'Sent payroll for override',
        },
        { transaction: t },
      );
      NotificationService.notifyAfterCommit(t, 'PAYROLL_OVERRIDE_AUTHORIZATION', {
        recordId: id,
        userId: requesterId,
        occurrence: audit.id,
      });
    });

    res.json(ApiResponse({ data: {}, message: 'Payroll queued for override approval' }));
  };

  static readonly approveOverride = async (req: Request, res: Response) => {
    const { id } = payrollIdParamSchema.parse(req.params);

    const payrollBatch = await PayrollBatch.findByPk(id);
    if (!payrollBatch) {
      throw ApiError.notFound('Payroll batch record not found');
    }

    await db.transaction(async (t) => {
      if (payrollBatch.status !== 'PENDING_OVERRIDE_APPROVAL') throw ApiError.conflict('No override is pending.');
      const [updated] = await PayrollBatch.update(
        { status: 'OVERRIDE_APPROVED' },
        {
          where: { id, status: 'PENDING_OVERRIDE_APPROVAL' },
          transaction: t,
        },
      );
      if (!updated) throw ApiError.conflict('Payroll override already processed.');
      const submission = await AuditLog.findOne({
        where: { entity: 'Payroll', entityId: String(id), description: 'Sent payroll for override' },
        order: [['id', 'DESC']],
        transaction: t,
      });

      const requesterId = req.user?.id as number;
      await AuditLog.create(
        {
          userId: requesterId,
          action: 'UPDATE',
          entity: 'Payroll',
          entityId: String(id),
          description: 'Approved payroll override',
        },
        { transaction: t },
      );
      if (submission?.userId)
        NotificationService.notifyAfterCommit(t, 'PAYROLL_OVERRIDE_APPROVED', {
          recordId: id,
          userId: submission.userId,
          occurrence: submission.id,
        });
    });

    res.json(ApiResponse({ data: {}, message: 'Payroll override approved' }));
  };
}
