import { Department } from '../department/department.model';
import { EmployeeAssignmentHistory } from '../employee/employee-assignment';
import { EmployeeChangeRequest } from '../employee/employee-change-request.model';
import { EmployeeDraft } from '../employee/employee-draft.model';
import { Employee } from '../employee/employee.model';
import { JobRole } from '../job-role/job-role.model';
import { Payroll } from './payroll.model';

/**
 * Payroll rows do not store the employee's staff ID, department or job role. These are worked out for the moment the row
 * was generated, from records the application already keeps:
 * - every approved employee change keeps a full draft of the details it applied;
 * - `employee_assignment_history` records department changes with their previous value.
 *
 * The current value is used only when nothing changed after the payroll row was generated. A value that cannot be
 * established is `null`, so callers can say so instead of showing today's details on an old payslip.
 */
export type EmployeeValues = { staffId: string | null; departmentId: number | null; jobRoleId: number | null };
export type ApprovedChange = EmployeeValues & { appliedAt: Date };
export type DepartmentChange = { appliedAt: Date; previousDepartmentId: number | null; newDepartmentId: number | null };

const last = <T>(items: T[]): T | undefined => items[items.length - 1];
const byDate = <T extends { appliedAt: Date }>(items: T[]) =>
  [...items].sort((a, b) => a.appliedAt.getTime() - b.appliedAt.getTime());

export function employeeValuesAt(
  at: Date,
  current: EmployeeValues,
  approvedChanges: ApprovedChange[],
  departmentChanges: DepartmentChange[],
): EmployeeValues {
  const isLater = (item: { appliedAt: Date }) => item.appliedAt.getTime() > at.getTime();
  const changes = byDate(approvedChanges);
  const moves = byDate(departmentChanges);
  const lastChange = last(changes.filter((item) => !isLater(item)));
  const changedLater = changes.some(isLater);
  // Without an earlier draft, the value before a later change is unknown.
  const known = changedLater ? lastChange : current;

  // Staff Movement also changes departments, so the department needs both sources.
  const lastMove = last(moves.filter((item) => !isLater(item)));
  const nextMove = moves.find(isLater);
  const changedBeforeNextMove = changes.some((item) => isLater(item) && (!nextMove || item.appliedAt < nextMove.appliedAt));
  let departmentId: number | null;
  if (!changedBeforeNextMove) {
    departmentId = nextMove ? nextMove.previousDepartmentId : current.departmentId;
  } else if (lastMove && (!lastChange || lastMove.appliedAt >= lastChange.appliedAt)) {
    departmentId = lastMove.newDepartmentId;
  } else {
    departmentId = lastChange?.departmentId ?? null;
  }

  return { staffId: known?.staffId ?? null, jobRoleId: known?.jobRoleId ?? null, departmentId };
}

const groupBy = <T>(items: T[], key: (item: T) => number) => {
  const groups = new Map<number, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
};

/** Adds `employeeAtPayroll` ({ staffId, department, jobRole }) to each payroll row. */
export async function attachEmployeeDetails(payrolls: Payroll[]): Promise<Payroll[]> {
  if (!payrolls.length) return payrolls;
  const employeeIds = [...new Set(payrolls.map((payroll) => payroll.employeeId))];

  const [employees, requests, history] = await Promise.all([
    Employee.findAll({ where: { id: employeeIds }, attributes: ['id', 'staffId', 'departmentId', 'jobRoleId'] }),
    EmployeeChangeRequest.findAll({
      where: { employeeId: employeeIds, status: 'APPROVED' },
      attributes: ['id', 'employeeId', 'reviewedDate'],
      include: [
        {
          model: EmployeeDraft,
          as: 'employeeDraft',
          attributes: ['id', 'staffId', 'departmentId', 'jobRoleId'],
          required: true,
        },
      ],
    }),
    EmployeeAssignmentHistory.findAll({
      where: { employeeId: employeeIds },
      attributes: ['employeeId', 'appliedAt', 'previousDepartmentId', 'newDepartmentId'],
    }),
  ]);
  const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
  const requestsByEmployee = groupBy(requests, (request) => request.employeeId);
  const historyByEmployee = groupBy(history, (row) => Number(row.get('employeeId')));

  const values = payrolls.map((payroll) => {
    const current = employeesById.get(payroll.employeeId);
    if (!current) return { staffId: null, departmentId: null, jobRoleId: null };
    return employeeValuesAt(
      payroll.get('createdAt') as Date,
      current,
      (requestsByEmployee.get(payroll.employeeId) ?? []).map((request) => {
        const { staffId, departmentId, jobRoleId } = request.get('employeeDraft') as EmployeeDraft;
        return { staffId, departmentId, jobRoleId, appliedAt: request.reviewedDate };
      }),
      (historyByEmployee.get(payroll.employeeId) ?? []).map((row) => row.get({ plain: true }) as DepartmentChange),
    );
  });

  const ids = (key: 'departmentId' | 'jobRoleId') => [...new Set(values.map((value) => value[key]).filter((id) => id != null))];
  const [departments, jobRoles] = await Promise.all([
    Department.findAll({ where: { id: ids('departmentId') }, attributes: ['id', 'name'] }),
    JobRole.findAll({ where: { id: ids('jobRoleId') }, attributes: ['id', 'title'] }),
  ]);
  const departmentNames = new Map(departments.map((department) => [department.id, department.name]));
  const jobRoleTitles = new Map(jobRoles.map((jobRole) => [jobRole.id, jobRole.title]));

  payrolls.forEach((payroll, index) => {
    const { staffId, departmentId, jobRoleId } = values[index]!;
    payroll.setDataValue(
      'employeeAtPayroll' as never,
      {
        staffId,
        department: departmentId == null ? null : (departmentNames.get(departmentId) ?? null),
        jobRole: jobRoleId == null ? null : (jobRoleTitles.get(jobRoleId) ?? null),
      } as never,
    );
  });
  return payrolls;
}
