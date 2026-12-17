import { DataTypes, Model, Transaction } from 'sequelize';
import { db } from '../../db';

/**
 * Append-only organizational assignment history (Revision 3, D11, D26). The `employees` row stays the source of truth
 * for the current assignment; this table records each authorized change and its source.
 */
export const EmployeeAssignmentHistory = db.define(
  'employee_assignment_history',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employeeId: { type: DataTypes.INTEGER, allowNull: false },
    previousCompanyId: DataTypes.INTEGER,
    newCompanyId: DataTypes.INTEGER,
    previousDepartmentId: DataTypes.INTEGER,
    newDepartmentId: DataTypes.INTEGER,
    previousSupervisorId: DataTypes.INTEGER,
    newSupervisorId: DataTypes.INTEGER,
    effectiveDate: { type: DataTypes.DATEONLY, allowNull: false },
    payrollStartPeriod: DataTypes.STRING(7),
    appliedAt: { type: DataTypes.DATE, allowNull: false },
    source: { type: DataTypes.STRING(32), allowNull: false },
    sourceId: { type: DataTypes.INTEGER, allowNull: false },
    sourceReference: DataTypes.STRING(40),
    appliedByUserId: { type: DataTypes.INTEGER, allowNull: false },
  },
  { tableName: 'employee_assignment_history', underscored: true, timestamps: true },
);
const appendOnly = () => {
  throw new Error('Employee assignment history is append-only');
};
EmployeeAssignmentHistory.beforeUpdate(appendOnly);
EmployeeAssignmentHistory.beforeBulkUpdate(appendOnly);
EmployeeAssignmentHistory.beforeDestroy(appendOnly);
EmployeeAssignmentHistory.beforeBulkDestroy(appendOnly);

export interface Assignment {
  companyId: number | null;
  departmentId: number | null;
  supervisorId: number | null;
}
export const sameAssignment = (a: Assignment, b: Assignment) =>
  a.companyId === b.companyId && a.departmentId === b.departmentId && (a.supervisorId ?? null) === (b.supervisorId ?? null);

/** Records an authorized assignment change. No row is written when nothing organizational changed. */
export async function recordAssignmentChange(
  input: {
    employeeId: number;
    previous: Assignment;
    next: Assignment;
    effectiveDate: string;
    payrollStartPeriod?: string | null;
    source: 'STAFF_MOVEMENT' | 'EMPLOYEE_MAINTENANCE';
    sourceId: number;
    sourceReference?: string | null;
    appliedByUserId: number;
  },
  transaction: Transaction,
): Promise<Model | null> {
  if (sameAssignment(input.previous, input.next)) {
    return null;
  }
  return EmployeeAssignmentHistory.create(
    {
      employeeId: input.employeeId,
      previousCompanyId: input.previous.companyId,
      newCompanyId: input.next.companyId,
      previousDepartmentId: input.previous.departmentId,
      newDepartmentId: input.next.departmentId,
      previousSupervisorId: input.previous.supervisorId,
      newSupervisorId: input.next.supervisorId,
      effectiveDate: input.effectiveDate,
      payrollStartPeriod: input.payrollStartPeriod ?? null,
      appliedAt: new Date(),
      source: input.source,
      sourceId: input.sourceId,
      sourceReference: input.sourceReference ?? null,
      appliedByUserId: input.appliedByUserId,
    },
    { transaction },
  );
}
