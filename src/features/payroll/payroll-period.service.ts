import Decimal from 'decimal.js';
import { Model } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { Employee } from '../employee/employee.model';
import { EmployeeSuspension } from '../employee/employee-suspension.model';
import { Exit } from '../exit/exit.model';
import type { PayPeriod } from './payroll.utils';

export class PayrollPeriodService {
  private static day(value: string | Date | null | undefined, label: string, employeeId: number): number {
    if (!value) {
      throw ApiError.conflict(`${label} is missing for employee ${employeeId}.`);
    }
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) {
      throw ApiError.conflict(`${label} is invalid for employee ${employeeId}.`);
    }
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86400000;
  }

  static companyForPeriod({
    employee,
    payPeriod,
    assignments,
  }: {
    employee: Employee;
    payPeriod: PayPeriod;
    assignments: Model[];
  }): number {
    const transitions = assignments.filter((entry) => entry.get('previousCompanyId') !== entry.get('newCompanyId'));
    let payrollCompany = transitions.length ? Number(transitions[0].get('previousCompanyId')) : employee.companyId;
    let lastCompany = payrollCompany;
    let previousPeriod = '';
    for (const entry of transitions) {
      const from = Number(entry.get('previousCompanyId'));
      const to = Number(entry.get('newCompanyId'));
      const period = entry.get('payrollStartPeriod') as string | null;
      const invalidPeriod = !period || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(period) || (previousPeriod && period < previousPeriod);
      if (!from || !to || from !== lastCompany || invalidPeriod) {
        throw ApiError.conflict(`Payroll company history is incomplete for employee ${employee.id}.`);
      }
      if (period! <= payPeriod) {
        payrollCompany = to;
      }
      lastCompany = to;
      previousPeriod = period!;
    }
    if (lastCompany !== employee.companyId) {
      throw ApiError.conflict(`Payroll company history is inconsistent for employee ${employee.id}.`);
    }
    return payrollCompany;
  }

  private static employmentWindow({
    employee,
    payPeriod,
    exits,
    approvedStatus,
  }: {
    employee: Employee;
    payPeriod: PayPeriod;
    exits: Exit[];
    approvedStatus: Employee['status'];
  }) {
    if (exits.length > 1) {
      throw ApiError.conflict(`Employment exit history is ambiguous for employee ${employee.id}.`);
    }
    const [year, month] = payPeriod.split('-').map(Number);
    const periodStart = Date.UTC(year, month - 1, 1) / 86400000;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const periodEnd = periodStart + daysInMonth - 1;
    const hireDay = this.day(employee.hireDate, 'Hire date', employee.id);
    const lastWorkingDate = exits[0]?.lastWorkingDate ?? (approvedStatus === 'EXITED' ? employee.exitDate : null);
    if (approvedStatus === 'EXITED' && !lastWorkingDate) {
      throw ApiError.conflict(`The exit date is missing for employee ${employee.id}.`);
    }
    const exitDay = lastWorkingDate ? this.day(lastWorkingDate, 'Exit date', employee.id) : null;
    if (exitDay !== null && exitDay < hireDay) {
      throw ApiError.conflict(`Employment dates are inconsistent for employee ${employee.id}.`);
    }
    const start = Math.max(periodStart, hireDay);
    const end = Math.min(periodEnd, exitDay ?? periodEnd);
    if (start > end) {
      return null;
    }
    return { start, end, daysInMonth };
  }

  static isEmployed(input: {
    employee: Employee;
    payPeriod: PayPeriod;
    exits: Exit[];
    approvedStatus: Employee['status'];
  }): boolean {
    return this.employmentWindow(input) !== null;
  }

  static payFactor({
    employee,
    payPeriod,
    suspensions,
    exits,
    approvedStatus,
  }: {
    employee: Employee;
    payPeriod: PayPeriod;
    suspensions: EmployeeSuspension[];
    exits: Exit[];
    approvedStatus: Employee['status'];
  }): number | null {
    const window = this.employmentWindow({ employee, payPeriod, exits, approvedStatus });
    if (!window) {
      return null;
    }
    const { start, end, daysInMonth } = window;
    if (approvedStatus === 'SUSPENDED' && !suspensions.some((item) => item.status === 'ACTIVE')) {
      throw ApiError.conflict(`Suspension history is missing for employee ${employee.id}.`);
    }
    let payableDays = new Decimal(end - start + 1);
    let previousEnd = -Infinity;
    const periods = suspensions
      .map((suspension) => ({
        suspension,
        first: this.day(suspension.startDate, 'Suspension start date', employee.id),
        last: suspension.endDate ? this.day(suspension.endDate, 'Suspension end date', employee.id) : Infinity,
      }))
      .sort((a, b) => a.first - b.first);
    for (const { suspension, first, last } of periods) {
      if (
        (suspension.status === 'CLOSED' && !suspension.endDate) ||
        last < first ||
        first <= previousEnd ||
        !Number.isInteger(suspension.payPercentage) ||
        suspension.payPercentage < 0 ||
        suspension.payPercentage > 100
      ) {
        throw ApiError.conflict(`Suspension history is inconsistent for employee ${employee.id}.`);
      }
      previousEnd = last;
      const overlap = Math.max(0, Math.min(end, last) - Math.max(start, first) + 1);
      payableDays = payableDays.minus(new Decimal(overlap).mul(100 - suspension.payPercentage).div(100));
    }
    return payableDays.div(daysInMonth).toNumber();
  }
}
