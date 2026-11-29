import { Op } from 'sequelize';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { Department } from '../department/department.model';
import { Employee } from '../employee/employee.model';
import { User } from '../users/user.model';
import { JobRole } from '../job-role/job-role.model';
import { identity, hodRole, principalFor, requireStageActor } from './staff-movement.authority';
import { businessDate } from './staff-movement.intake';
import {
  MovementBranch,
  MovementCategory,
  MovementCostCentre,
  MovementGrade,
  MovementLegalEntity,
  MovementLocation,
  MovementPosition,
} from './staff-movement.models';

export async function portalOptions(userId: number) {
  return db.transaction(async (transaction) => {
    const actor = await identity(userId, transaction);
    if (!actor) throw ApiError.forbidden('Active movement identity required');
    const companyId = actor.employee.companyId;
    const configure = !!(await identity(userId, transaction, 'MANAGE_STAFF_MOVEMENT_CONFIGURATION'));
    const departments = await Department.findAll({ where: { companyId }, attributes: ['id', 'name', 'companyId'], transaction });
    const scopes: Record<string, number[]> = {};
    const on = businessDate();
    for (const [permission, roles] of [
      ['REVIEW_STAFF_MOVEMENT', ['CURRENT_HOD', 'RECEIVING_HOD', 'HR_OFFICER']],
      ['APPROVE_STAFF_MOVEMENT', ['HEAD_OF_HR', 'EXECUTIVE', 'FINANCIAL']],
    ] as const) {
      if (!(await identity(userId, transaction, permission))) continue;
      for (const role of roles)
        for (const department of departments) {
          const principal = await principalFor(department, role, on, on, transaction);
          if (!principal) continue;
          try {
            await requireStageActor(
              {
                actorId: userId,
                makerId: -1,
                subjectId: -1,
                department,
                role,
                stageScope: hodRole(role) || principal.assignment.get('departmentId') != null ? 'DEPARTMENT' : 'ORGANIZATION',
              },
              transaction,
            );
            (scopes[role] ??= []).push(department.id);
          } catch (error) {
            if (!(error instanceof ApiError && error.code === 403)) throw error;
          }
        }
    }
    const departmentId = { [Op.in]: departments.map((d) => d.id) };
    const people = await Employee.findAll({
      where: { companyId, status: { [Op.in]: ['ACTIVE', 'ON_LEAVE'] } },
      attributes: [
        'id',
        'firstName',
        'lastName',
        'departmentId',
        'jobRoleId',
        'staffId',
        'supervisorId',
        ...(configure ? ['email'] : []),
      ],
      transaction,
    });
    const employees = people
      .filter(
        (p) =>
          configure ||
          p.id === actor.employee.id ||
          scopes.HR_OFFICER?.includes(p.departmentId!) ||
          scopes.CURRENT_HOD?.includes(p.departmentId!) ||
          scopes.RECEIVING_HOD?.some((id) => id !== p.departmentId),
      )
      .map((p) => ({
        id: p.id,
        name: [p.firstName, p.lastName].join(' '),
        staffId: p.staffId,
        departmentId: p.departmentId,
        designationId: p.jobRoleId,
        managerId: p.supervisorId,
      }));
    const users = configure
      ? await User.findAll({
          where: { email: { [Op.in]: people.map((p) => p.email) }, status: 'ACTIVE' },
          attributes: ['id', 'firstName', 'lastName'],
          transaction,
        })
      : [];
    const masters = await Promise.all(
      [MovementBranch, MovementLocation, MovementGrade, MovementCostCentre, MovementLegalEntity].map((model) =>
        model.findAll({ attributes: ['id', 'name'], where: { companyId, active: true }, transaction }),
      ),
    );
    return {
      companyId,
      employeeId: actor.employee.id,
      configure,
      globalManager: configure && actor.user.role === 'admin',
      scopes,
      departments,
      employees,
      users: users.map((u) => ({ id: u.id, name: [u.firstName, u.lastName].join(' ') })),
      managers: people.map((p) => ({ id: p.id, name: [p.firstName, p.lastName].join(' ') })),
      categories: await MovementCategory.findAll({ attributes: ['id', 'name'], where: { active: true }, transaction }),
      designations: (
        await JobRole.findAll({ attributes: ['id', 'title', 'departmentId'], where: { departmentId }, transaction })
      ).map((r) => ({ id: r.id, name: r.title, departmentId: r.departmentId })),
      positions: await MovementPosition.findAll({
        attributes: ['id', 'name', 'departmentId', 'jobRoleId'],
        where: { departmentId, active: true },
        transaction,
      }),
      branches: masters[0],
      locations: masters[1],
      grades: masters[2],
      costCentres: masters[3],
      legalEntities: masters[4],
    };
  });
}
