import { col, fn, literal, Op, WhereOptions } from 'sequelize';
import { Company } from '../features/company/company.model';
import { Department } from '../features/department/department.model';
import { Employee } from '../features/employee/employee.model';
import { Leave } from '../features/leave/leave.model';
import { Loan } from '../features/loans/loan.model';
import { Onboarding } from '../features/onboarding/onboarding.model';
import { TrainingRequest } from '../features/training/training-request.model';
import { HrScopeCoverage } from './hr-dashboard/hr-organizational-scope.service';

export interface DashboardStatsParams {
  from: string;
  to: string;
  companyId?: number;
  departmentId?: number;
}

const CURRENT_WORKFORCE = ['ACTIVE', 'ON_LEAVE', 'SUSPENDED'];
const ACTIVE_EMPLOYEES = ['ACTIVE', 'ON_LEAVE'];

interface CountRow {
  id: number;
  value: string | number;
}

export class DashboardRepository {
  static organizationalWhere(scope: HrScopeCoverage, filters: Pick<DashboardStatsParams, 'companyId' | 'departmentId'>) {
    const where: WhereOptions = {};
    if (filters.companyId) {
      where.companyId = filters.companyId;
    } else if (!scope.groupWide) {
      where.companyId = { [Op.in]: scope.companyIds };
    }
    if (filters.departmentId) {
      where.departmentId = filters.departmentId;
    }
    return where;
  }

  static workforceWhere(scope: HrScopeCoverage, filters: Pick<DashboardStatsParams, 'companyId' | 'departmentId'>) {
    return { ...this.organizationalWhere(scope, filters), status: { [Op.in]: CURRENT_WORKFORCE } };
  }

  static async getWorkforceSummary(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    const row = (await Employee.findOne({
      attributes: [
        [fn('COUNT', col('id')), 'totalWorkforce'],
        [literal(`SUM(CASE WHEN status IN ('ACTIVE', 'ON_LEAVE') THEN 1 ELSE 0 END)`), 'activeEmployees'],
        [literal(`SUM(CASE WHEN status = 'SUSPENDED' THEN 1 ELSE 0 END)`), 'suspendedEmployees'],
      ],
      where: this.workforceWhere(scope, filters),
      raw: true,
    })) as unknown as { totalWorkforce: string | number; activeEmployees: string | number; suspendedEmployees: string | number };

    return {
      totalWorkforce: Number(row?.totalWorkforce ?? 0),
      activeEmployees: Number(row?.activeEmployees ?? 0),
      suspendedEmployees: Number(row?.suspendedEmployees ?? 0),
    };
  }

  static getEmployeesOnLeaveToday(scope: HrScopeCoverage, filters: DashboardStatsParams, today: string) {
    return Leave.count({
      distinct: true,
      col: 'employee_id',
      where: { status: 'approved', startDate: { [Op.lte]: today }, endDate: { [Op.gte]: today } },
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: [],
          required: true,
          where: { ...this.organizationalWhere(scope, filters), status: { [Op.in]: ACTIVE_EMPLOYEES } },
        },
      ],
    });
  }

  static getNewHires(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    return Employee.count({
      where: {
        ...this.organizationalWhere(scope, filters),
        hireDate: { [Op.between]: [filters.from, filters.to] },
        status: { [Op.notIn]: ['PENDING_APPROVAL', 'CANCELLED'] },
      },
    });
  }

  static getHiringTrend(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    return Employee.findAll({
      attributes: [
        [fn('DATE_FORMAT', col('hire_date'), '%Y-%m'), 'month'],
        [fn('COUNT', col('id')), 'value'],
      ],
      where: {
        ...this.organizationalWhere(scope, filters),
        hireDate: { [Op.between]: [filters.from, filters.to] },
        status: { [Op.notIn]: ['PENDING_APPROVAL', 'CANCELLED'] },
      },
      group: [literal("DATE_FORMAT(hire_date, '%Y-%m')") as unknown as string],
      order: [[literal('month'), 'ASC']],
      raw: true,
    }) as unknown as Promise<Array<{ month: string; value: string | number }>>;
  }

  static async getDepartmentOptions(companyId: number) {
    const rows = (await Employee.findAll({
      attributes: [[col('department_id'), 'id']],
      where: { companyId, status: { [Op.in]: CURRENT_WORKFORCE } },
      group: [col('department_id')],
      raw: true,
    })) as unknown as Array<{ id: number }>;
    if (!rows.length) {
      return [];
    }
    return Department.findAll({
      where: { id: { [Op.in]: rows.map((row) => Number(row.id)) }, companyId },
      attributes: ['id', 'name', 'companyId'],
      order: [['name', 'ASC']],
    });
  }

  static getGenderDistribution(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    return Employee.findAll({
      attributes: [
        [fn('COALESCE', col('gender'), 'UNKNOWN'), 'name'],
        [fn('COUNT', col('id')), 'value'],
      ],
      where: this.workforceWhere(scope, filters),
      group: [fn('COALESCE', col('gender'), 'UNKNOWN') as unknown as string],
      raw: true,
    }) as unknown as Promise<Array<{ name: string; value: string | number }>>;
  }

  static async getCompanyDistribution(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    const counts = (await Employee.findAll({
      attributes: [
        [col('company_id'), 'id'],
        [fn('COUNT', col('id')), 'value'],
      ],
      where: this.workforceWhere(scope, filters),
      group: [col('company_id')],
      raw: true,
    })) as unknown as CountRow[];
    const companies = counts.length
      ? await Company.findAll({ where: { id: { [Op.in]: counts.map((row) => Number(row.id)) } }, attributes: ['id', 'name'] })
      : [];
    const names = new Map(companies.map((company) => [company.id, company.name]));
    return counts.map((row) => ({
      id: Number(row.id),
      name: names.get(Number(row.id)) ?? 'Unknown SBU',
      value: Number(row.value),
    }));
  }

  static async getDepartmentDistribution(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    const counts = (await Employee.findAll({
      attributes: [
        [col('department_id'), 'id'],
        [fn('COUNT', col('id')), 'value'],
      ],
      where: this.workforceWhere(scope, filters),
      group: [col('department_id')],
      raw: true,
    })) as unknown as CountRow[];
    const departments = counts.length
      ? await Department.findAll({
          where: { id: { [Op.in]: counts.map((row) => Number(row.id)) } },
          attributes: ['id', 'name', 'companyId'],
        })
      : [];
    const names = new Map(departments.map((department) => [department.id, department.name]));
    return counts.map((row) => ({
      id: Number(row.id),
      name: names.get(Number(row.id)) ?? 'Unknown department',
      value: Number(row.value),
    }));
  }

  static getTenureDistribution(scope: HrScopeCoverage, filters: DashboardStatsParams, today: string) {
    const bucket = `CASE
      WHEN TIMESTAMPDIFF(YEAR, hire_date, :today) < 1 THEN 'Under 1 year'
      WHEN TIMESTAMPDIFF(YEAR, hire_date, :today) < 3 THEN '1-2 years'
      WHEN TIMESTAMPDIFF(YEAR, hire_date, :today) < 6 THEN '3-5 years'
      ELSE '6+ years' END`;
    return Employee.findAll({
      attributes: [
        [literal(bucket), 'name'],
        [fn('COUNT', col('id')), 'value'],
      ],
      where: this.workforceWhere(scope, filters),
      replacements: { today },
      group: [literal(bucket) as unknown as string],
      order: [[literal(`FIELD(name, 'Under 1 year', '1-2 years', '3-5 years', '6+ years')`), 'ASC']],
      raw: true,
    }) as unknown as Promise<Array<{ name: string; value: string | number }>>;
  }

  static getPendingLeaveApprovals(scope: HrScopeCoverage, filters: DashboardStatsParams, supervisorEmployeeId?: number) {
    if (!supervisorEmployeeId) {
      return Promise.resolve(0);
    }
    return Leave.count({
      where: { status: 'PENDING_APPROVAL' },
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: [],
          required: true,
          where: { ...this.organizationalWhere(scope, filters), supervisorId: supervisorEmployeeId },
        },
      ],
    });
  }

  static getPendingLoans(
    scope: HrScopeCoverage,
    filters: DashboardStatsParams,
    stage: 'PENDING_REVIEW' | 'PENDING_APPROVAL',
    actorUserId: number,
    actorEmployeeId?: number,
  ) {
    const where: WhereOptions = { status: stage };
    if (actorEmployeeId) {
      where.employeeId = { [Op.ne]: actorEmployeeId };
    }
    if (stage === 'PENDING_APPROVAL') {
      where.reviewedBy = { [Op.ne]: actorUserId };
    }
    return Loan.count({
      where,
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: [],
          required: true,
          where: this.organizationalWhere(scope, filters),
        },
      ],
    });
  }

  static getPendingTraining(
    scope: HrScopeCoverage,
    filters: DashboardStatsParams,
    stage: 'PENDING_HR_REVIEW' | 'PENDING_HR_APPROVAL',
  ) {
    return TrainingRequest.count({
      where: { status: stage },
      include: [
        {
          model: Employee,
          attributes: [],
          required: true,
          where: this.organizationalWhere(scope, filters),
        },
      ],
    });
  }

  static getPendingOnboarding(scope: HrScopeCoverage, filters: DashboardStatsParams) {
    return Onboarding.count({
      distinct: true,
      col: 'employee_id',
      where: { status: 'submitted' },
      include: [
        {
          model: Employee,
          as: 'employee',
          attributes: [],
          required: true,
          where: this.organizationalWhere(scope, filters),
        },
      ],
    });
  }
}
