import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { ApprovalUtil } from '../../utils/approval.util';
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

    res.json(apiResponse({ data: batch ?? {} }));
  };

  static async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const { page, rows } = req.pagination;
      const offset = (page - 1) * rows;

      const { count, rows: payrolls } = await Payroll.findAndCountAll({
        attributes: PayrollRepository.batchAttributes,
        limit: rows,
        offset,
        include: [
          { model: PayrollBatch, attributes: [], required: true, where: PayrollBatch.currentScope() },
          { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] },
        ],
        order: [['createdAt', 'DESC']],
      });

      res.json(
        apiResponse({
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
        apiResponse({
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
      attributes: PayrollRepository.batchAttributes,
      include: [
        { model: PayrollBatch, attributes: [], required: true },
        { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] },
      ],
    });

    if (!payroll) {
      throw ApiError.notFound('Payroll record not found');
    }

    res.json(apiResponse({ data: payroll, message: 'Payroll record fetched successfully' }));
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
      apiResponse({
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

      res.status(201).json(apiResponse({ data: { id: result.id }, message: 'Payroll generated successfully' }));
    } catch (error) {
      next(error);
    }
  };

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = payrollIdParamSchema.parse(req.params);
      const { basicSalary } = req.body;

      const payroll = await Payroll.findByPk(id);

      if (!payroll) {
        throw ApiError.notFound('Payroll record not found');
      }

      const currentBatch = await PayrollBatch.findOne({ where: { batchId: payroll.batchId, ...PayrollBatch.currentScope() } });
      if (!currentBatch) {
        throw ApiError.conflict('Historical payroll records cannot be changed.');
      }

      await payroll.update({
        basicSalary,
      });

      const updatedPayroll = await Payroll.findByPk(id, {
        attributes: PayrollRepository.batchAttributes,
        include: [
          { model: PayrollBatch, attributes: [], required: true },
          { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] },
        ],
      });

      res.json(apiResponse({ data: updatedPayroll, message: 'Payroll updated successfully' }));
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
    res.json(apiResponse({ data: result, message: 'Payroll marked as approved' }));
  }

  private static async rejectWithComment(req: Request, res: Response, approverNote: string) {
    const { id } = payrollIdParamSchema.parse(req.params);

    const checkerId = req.user?.id;

    if (!checkerId) {
      throw ApiError.forbidden('Checker ID is not provided');
    }

    const result = await PayrollService.rejectBatch({ id, checkerId, approverNote });
    res.json(apiResponse({ data: { id: result }, message: 'Payroll marked as rejected' }));
  }

  static readonly queueForOverride = async (req: Request, res: Response) => {
    const { id } = payrollIdParamSchema.parse(req.params);

    const requesterId = req.user?.id;
    if (!requesterId) {
      throw ApiError.forbidden('Requester ID is not provided');
    }
    await PayrollService.requestOverride({ id, requesterId });

    res.json(apiResponse({ data: {}, message: 'Payroll queued for override approval' }));
  };

  static readonly overrideHistory = async (req: Request, res: Response) => {
    const { id } = payrollIdParamSchema.parse(req.params);
    const history = await PayrollService.getOverrideHistory(id);
    res.json(apiResponse({ data: history, message: 'Payroll override history retrieved' }));
  };

  static readonly approveOverride = async (req: Request, res: Response) => {
    const { id } = payrollIdParamSchema.parse(req.params);
    if (!req.user?.id) {
      throw ApiError.forbidden('Checker ID is not provided');
    }
    await PayrollService.decideOverride({
      id,
      checkerId: req.user.id,
      approved: true,
      comment: ApprovalUtil.parseComment(req.body, 'APPROVED'),
    });
    res.json(apiResponse({ data: {}, message: 'Payroll override approved' }));
  };

  static readonly rejectOverride = async (req: Request, res: Response) => {
    const { id } = payrollIdParamSchema.parse(req.params);
    if (!req.user?.id) {
      throw ApiError.forbidden('Checker ID is not provided');
    }
    await PayrollService.decideOverride({
      id,
      checkerId: req.user.id,
      approved: false,
      comment: ApprovalUtil.parseComment(req.body, 'REJECTED'),
    });
    res.json(apiResponse({ data: {}, message: 'Payroll override rejected' }));
  };
}
