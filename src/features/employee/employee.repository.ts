import { CreationAttributes, InferAttributes, InferCreationAttributes, literal, Op, Transaction } from 'sequelize';
import { db } from '../../db';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { JobRole } from '../job-role/job-role.model';
import { changeRequestStatus, EmployeeChangeRequest } from './employee-change-request.model';
import { employeeStatus } from './employee-schema';
import { Employee } from './employee.model';

export interface ReadAllProps {
  rows: number;
  page: number;
  companyId: number;
  filters: { [key: string]: any };
  orderBy?: string;
  orderDirection?: 'ASC' | 'DESC';
}

export const DEFAULT_EMPLOYEE_INCLUDE_FIELDS = ['id', 'firstName', 'lastName', 'staffId', 'email'];

export type ReadAllPropsWithNoCompany = Omit<ReadAllProps, 'companyId'>;

export class EmployeeRepository {
  static readonly findAuditDirectory = ({ page, rows, filters }: ReadAllPropsWithNoCompany) => {
    const where: any = { status: { [Op.notIn]: ['EXITED', 'PENDING_APPROVAL', 'CANCELLED'] } };
    if (filters.search) {
      where[Op.or] = [{ firstName: { [Op.like]: `%${filters.search}%` } }, { lastName: { [Op.like]: `%${filters.search}%` } }];
    }

    return Employee.findAndCountAll({
      where,
      attributes: ['id', 'firstName', 'lastName'],
      include: [{ model: Department, as: 'department', attributes: ['name'] }],
      limit: rows,
      offset: (page - 1) * rows,
      order: [
        ['lastName', 'ASC'],
        ['firstName', 'ASC'],
        ['id', 'ASC'],
      ],
    });
  };

  private static readonly includes = [
    { model: JobRole, as: 'jobRole', attributes: ['id', 'title', 'description'] },
    { model: Department, as: 'department', attributes: ['id', 'name', 'description'] },
    { model: Company, as: 'company', attributes: ['id', 'name', 'description'] },
    { model: Employee, as: 'supervisor', attributes: ['id', 'firstName', 'lastName', 'staffId'], required: false },
  ];
  static readonly create = (employee: InferCreationAttributes<Employee>, transaction: Transaction) => {
    return Employee.create(employee, { transaction });
  };

  static readonly createModificationRequest = (
    changeRequest: CreationAttributes<EmployeeChangeRequest>,
    transaction: Transaction,
  ) => {
    return EmployeeChangeRequest.create(changeRequest, { transaction });
  };

  static readonly updateRequestStatus = async (
    id: number,
    status: (typeof changeRequestStatus)[number],
    checkerId: number,
    transaction?: any,
  ) => {
    return EmployeeChangeRequest.update({ status, reviewedBy: checkerId }, { where: { id }, transaction });
  };

  private static payrollCandidateScope(companyId: number) {
    return {
      status: ['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'EXITED', 'PENDING_APPROVAL'],
      [Op.or]: [
        { companyId },
        {
          id: {
            [Op.in]: literal(
              `(SELECT employee_id FROM employee_assignment_history WHERE previous_company_id = ${db.escape(companyId)} OR new_company_id = ${db.escape(companyId)})`,
            ),
          },
        },
      ],
    };
  }

  static readonly payrollCandidateCompanies = async (companyId: number, transaction?: Transaction) => {
    const candidates = await Employee.findAll({
      where: this.payrollCandidateScope(companyId),
      attributes: ['companyId'],
      group: ['companyId'],
      transaction,
      raw: true,
    });
    return candidates.map((employee) => employee.companyId);
  };

  static readonly payrollCandidates = ({
    rows,
    page,
    companyId,
    transaction,
  }: {
    rows: number;
    page: number;
    companyId: number;
    payPeriod?: string;
    transaction?: Transaction;
  }) => {
    const offset = (page - 1) * rows;
    return Employee.findAll({
      where: this.payrollCandidateScope(companyId),
      order: [['id', 'ASC']],
      limit: rows,
      offset,
      transaction,
    });
  };

  static readonly read = ({ rows = 25, page = 1, filters, orderBy = 'createdAt', orderDirection = 'ASC' }: ReadAllProps) => {
    const offset = (page - 1) * rows;

    const where: any = {};

    if (filters.search) {
      where[Op.or] = [
        { firstName: { [Op.like]: `%${filters.search}%` } },
        { lastName: { [Op.like]: `%${filters.search}%` } },
        { email: { [Op.like]: `%${filters.search}%` } },
      ];
    }
    if (filters.companyId) {
      where.companyId = filters.companyId;
    }

    if (filters.status && employeeStatus.includes(filters.status?.toUpperCase())) {
      where.status = filters.status;
    }

    if (filters.hireDateFrom || filters.hireDateTo) {
      where.hireDate = {
        ...(filters.hireDateFrom && { [Op.gte]: filters.hireDateFrom }),
        ...(filters.hireDateTo && { [Op.lte]: filters.hireDateTo }),
      };
    }

    return Employee.findAndCountAll({
      where,
      include: this.includes,
      limit: rows,
      offset,
      order: [[orderBy, orderDirection]],
    });
  };

  static readonly readWithNoCompany = ({
    rows = 25,
    page = 1,
    filters,
    orderBy = 'createdAt',
    orderDirection = 'ASC',
  }: ReadAllPropsWithNoCompany) => {
    const offset = (page - 1) * rows;

    const where: any = {};

    if (filters.search) {
      where[Op.or] = [
        { firstName: { [Op.like]: `%${filters.search}%` } },
        { lastName: { [Op.like]: `%${filters.search}%` } },
        { email: { [Op.like]: `%${filters.search}%` } },
      ];
    }
    if (filters.supervisorId) {
      where.supervisorId = filters.supervisorId;
    }
    if (filters.companyId) {
      where.companyId = filters.companyId;
    }

    if (filters.status && employeeStatus.includes(filters.status?.toUpperCase())) {
      where.status = filters.status;
    }

    if (filters.hireDateFrom || filters.hireDateTo) {
      where.hireDate = {
        ...(filters.hireDateFrom && { [Op.gte]: filters.hireDateFrom }),
        ...(filters.hireDateTo && { [Op.lte]: filters.hireDateTo }),
      };
    }

    return Employee.findAndCountAll({
      where,
      include: this.includes,
      limit: rows,
      offset,
      order: [[orderBy, orderDirection]],
    });
  };
  static readonly readWithNoCompanyMini = ({
    rows = 25,
    page = 1,
    filters,
    orderBy = 'createdAt',
    orderDirection = 'ASC',
  }: ReadAllPropsWithNoCompany) => {
    const offset = (page - 1) * rows;

    const where: any = {};

    if (filters.search) {
      where[Op.or] = [
        { firstName: { [Op.like]: `%${filters.search}%` } },
        { lastName: { [Op.like]: `%${filters.search}%` } },
        { email: { [Op.like]: `%${filters.search}%` } },
      ];
    }
    if (filters.companyId) {
      where.companyId = filters.companyId;
    }

    if (filters.supervisorId) {
      where.supervisorId = filters.supervisorId;
    }
    if (filters.status && employeeStatus.includes(filters.status?.toUpperCase())) {
      where.status = filters.status;
    }

    if (filters.hireDateFrom || filters.hireDateTo) {
      where.hireDate = {
        ...(filters.hireDateFrom && { [Op.gte]: filters.hireDateFrom }),
        ...(filters.hireDateTo && { [Op.lte]: filters.hireDateTo }),
      };
    }

    return Employee.findAndCountAll({
      where,
      attributes: ['id', 'firstName', 'lastName', 'staffId'],
      include: this.includes,
      limit: rows,
      offset,
      order: [[orderBy, orderDirection]],
    });
  };

  static readonly readById = (id: string | number) => {
    return Employee.findByPk(id, {
      paranoid: false,
      include: [{ association: 'loans' }, ...this.includes],
    });
  };

  static readonly readMiniById = (id: number) => {
    return Employee.findByPk(id, {
      attributes: ['id', 'firstName', 'lastName', 'staffId', 'email', 'supervisorId', 'departmentId', 'jobRoleId'],
      include: this.includes,
    });
  };

  static readonly readIdByEmail = async (email: string) => {
    const employee = await Employee.findOne({ where: { email }, attributes: ['id'] });
    return employee?.id ?? null;
  };

  static readonly update = (id: number | string, employee: InferAttributes<Employee>) => {
    return Employee.update(employee, { where: { id }, paranoid: false });
  };

  static readonly findActiveDirectory = async ({
    rows,
    page,
    filters,
    orderBy = 'createdAt',
    orderDirection = 'DESC',
  }: ReadAllPropsWithNoCompany) => {
    const where: any = { status: { [Op.notIn]: ['EXITED', 'PENDING_APPROVAL', 'CANCELLED'] } };

    if (filters.search) {
      where[Op.or] = [
        { firstName: { [Op.like]: `%${filters.search}%` } },
        { lastName: { [Op.like]: `%${filters.search}%` } },
        { email: { [Op.like]: `%${filters.search}%` } },
      ];
    }

    if (filters.supervisorId) {
      where.supervisorId = filters.supervisorId;
    }
    if (filters.companyId) {
      where.companyId = filters.companyId;
    }

    if (filters.hireDateFrom || filters.hireDateTo) {
      where.hireDate = {
        ...(filters.hireDateFrom && { [Op.gte]: filters.hireDateFrom }),
        ...(filters.hireDateTo && { [Op.lte]: filters.hireDateTo }),
      };
    }

    return Employee.findAndCountAll({
      where,
      attributes: ['id', 'firstName', 'lastName', 'email', 'status', 'hireDate'],
      include: [
        { model: Company, as: 'company', attributes: ['name'] },
        { model: Department, as: 'department', attributes: ['name'] },
        { model: JobRole, as: 'jobRole', attributes: ['title'] },
      ],
      limit: rows,
      offset: (page - 1) * rows,
      order: [[orderBy, orderDirection]],
      nest: true,
    });
  };
}
