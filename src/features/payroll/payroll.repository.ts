import { CreationAttributes, Transaction, WhereOptions } from 'sequelize';
import { db } from '../../db';
import { Employee } from '../employee/employee.model';
import { ReadAllProps } from '../employee/employee.repository';
import { PayrollBatch } from './payroll-batch.model';
import { Payroll } from './payroll.model';

export class PayrollRepository {
  static readonly batchAttributes = {
    include: [
      [db.col('PayrollBatch.pay_period'), 'payPeriod'],
      [db.col('PayrollBatch.status'), 'status'],
      [db.literal('NULL'), 'paymentDate'],
    ] as Array<[ReturnType<typeof db.col>, string]>,
  };
  static readonly create = (payroll: CreationAttributes<Payroll>, transaction: Transaction) => {
    return Payroll.create(payroll, { transaction });
  };

  static readonly bulkCreate = (payrollData: Array<CreationAttributes<Payroll>>, transaction: Transaction) => {
    return Payroll.bulkCreate(payrollData, { transaction });
  };

  static readonly payPeriodExist = ({
    companyId,
    payPeriod,
    transaction,
  }: {
    payPeriod: string;
    companyId: number;
    transaction?: Transaction;
  }) => {
    return PayrollBatch.findOne({
      where: { payPeriod, companyId, ...PayrollBatch.currentScope() },
      order: [['id', 'desc']],
      transaction,
    });
  };

  static readonly readById = (id: string | number) => {
    return Payroll.findByPk(id);
  };

  static readonly readByPayPeriod = async ({
    rows,
    page,
    companyId,
    filters,
    orderBy = 'createdAt',
    orderDirection = 'ASC',
  }: ReadAllProps) => {
    const offset = (page - 1) * rows;

    const where: WhereOptions = {};

    const batchWhere = {
      ...PayrollBatch.currentScope(),
      ...(filters.status && { status: filters.status }),
      ...(filters.payPeriod && { payPeriod: filters.payPeriod }),
    };
    where.companyId = companyId;

    const { count, rows: data } = await Payroll.findAndCountAll({
      where,
      attributes: this.batchAttributes,
      include: [
        { model: PayrollBatch, attributes: [], required: true, where: batchWhere },
        {
          model: Employee,
          as: 'employee',
          attributes: ['id', 'staffId', 'firstName', 'lastName', 'email', 'departmentId', 'jobRoleId'],
        },
      ],
      limit: rows,
      offset,
      order: [[orderBy, orderDirection]],
    });

    const totals = (await Payroll.findOne({
      attributes: [
        [db.fn('SUM', db.col('gross_salary')), 'totalGrossPay'],
        [
          db.fn('SUM', db.literal('gross_salary - (pension_deduction + paye_deduction + nhf_deduction + loan_deduction)')),
          'totalNetPay',
        ],
      ],
      where,
      include: [{ model: PayrollBatch, attributes: [], required: true, where: batchWhere }],
      raw: true,
    })) as { totalGrossPay: number; totalNetPay: number } | null;

    return {
      count,
      rows: data,
      totalGrossPay: totals?.totalGrossPay || 0,
      totalNetPay: totals?.totalNetPay || 0,
    };
  };

  static readonly read = ({ rows, page, filters, orderBy = 'createdAt', orderDirection = 'ASC' }: ReadAllProps) => {
    const offset = (page - 1) * rows;

    const batchWhere = {
      ...PayrollBatch.currentScope(),
      ...(filters.status && { status: filters.status }),
      ...(filters.payPeriod && { payPeriod: filters.payPeriod }),
    };

    return Payroll.findAndCountAll({
      attributes: this.batchAttributes,
      include: [{ model: PayrollBatch, attributes: [], required: true, where: batchWhere }],
      limit: rows,
      offset,
      order: [[orderBy, orderDirection]],
    });
  };

  static readonly getByEmployee = async ({ employeeId, filters, rows, page }) => {
    const where: WhereOptions = { employeeId };
    const batchWhere: WhereOptions = { status: ['APPROVED', 'PAID'] };
    const offset = (page - 1) * rows;

    if (filters.payPeriod) {
      batchWhere.payPeriod = filters.payPeriod;
    }

    return Payroll.findAndCountAll({
      where,
      attributes: this.batchAttributes,
      limit: rows,
      offset,
      order: [['createdAt', 'DESC']],
      include: [
        { model: PayrollBatch, attributes: [], required: true, where: batchWhere },
        { model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName'] },
      ],
    });
  };
}
