import { Op, Transaction } from 'sequelize';
import { z } from 'zod';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { Employee } from '../employee/employee.model';
import { identity } from './staff-movement.authority';
import { TERMINAL_STATES } from './staff-movement.foundation';
import { fullName, id, parse, supervisoryEligibility } from './staff-movement.intake';
import { MovementRequest } from './staff-movement.models';
import { actorContext, ActorContext, Coverage } from './staff-movement.scope';

async function withContext<T>(userId: number, fn: (ctx: ActorContext, tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    const ctx = await actorContext(userId, tx);
    if (!ctx) {
      throw ApiError.forbidden('Active movement identity required');
    }
    if (!ctx.capable) {
      throw ApiError.forbidden('Staff Movement access required');
    }
    return fn(ctx, tx);
  });
}
const requireSupervisor = (ctx: ActorContext) => {
  if (!ctx.supervises) {
    throw ApiError.forbidden('Only supervisors with direct reports can start a Staff Movement request');
  }
};
const describeScope = (scope: Coverage | null) => scope && { groupWide: scope.group, companyIds: scope.companies };

/** Capabilities plus, for supervisors, their eligible direct reports and the destination SBUs. */
export function portalOptions(userId: number) {
  return withContext(userId, async (ctx, transaction) => {
    const me = ctx.actor;
    const team = ctx.supervises
      ? await Employee.findAll({
          where: { supervisorId: me.employee.id, status: { [Op.in]: ['ACTIVE', 'ON_LEAVE'] }, id: { [Op.ne]: me.employee.id } },
          attributes: ['id', 'firstName', 'lastName', 'staffId', 'companyId', 'departmentId', 'status'],
          order: [['firstName', 'ASC']],
          transaction,
        })
      : [];
    const active = team.length
      ? await MovementRequest.findAll({
          where: { employeeId: { [Op.in]: team.map((e) => e.id) }, status: { [Op.notIn]: [...TERMINAL_STATES] } },
          attributes: ['employeeId'],
          transaction,
        })
      : [];
    const busy = new Set(active.map((r) => Number(r.get('employeeId'))));
    const companies = ctx.supervises
      ? await Company.findAll({ attributes: ['id', 'name'], order: [['name', 'ASC']], transaction })
      : [];
    const departments = team.length
      ? await Department.findAll({
          where: { id: { [Op.in]: [...new Set(team.map((e) => e.departmentId!))] } },
          attributes: ['id', 'name'],
          transaction,
        })
      : [];
    const companyName = new Map(companies.map((c) => [c.id, c.name]));
    const departmentName = new Map(departments.map((d) => [d.id, d.name]));
    return {
      employeeId: me.employee.id,
      capabilities: {
        initiate: ctx.supervises,
        hrOfficer: !!ctx.officer,
        hrManager: !!ctx.manager,
        configure: !!(await identity(userId, transaction, 'MANAGE_STAFF_MOVEMENT_CONFIGURATION')),
      },
      hrScope: { officer: describeScope(ctx.officer), manager: describeScope(ctx.manager) },
      team: team.map((e) => ({
        id: e.id,
        name: fullName(e),
        staffId: e.staffId,
        status: e.status,
        companyId: e.companyId,
        companyName: companyName.get(e.companyId) ?? null,
        departmentId: e.departmentId,
        departmentName: departmentName.get(e.departmentId!) ?? null,
        supervisorId: me.employee.id,
        supervisorName: fullName(me.employee),
        hasActiveMovement: busy.has(e.id),
      })),
      companies,
    };
  });
}

const departmentQuery = z.strictObject({ companyId: z.coerce.number().pipe(id) });
export function destinationDepartments(userId: number, query: unknown) {
  const { companyId } = parse(departmentQuery, query);
  return withContext(userId, async (ctx, transaction) => {
    requireSupervisor(ctx);
    if (!(await Company.findByPk(companyId, { transaction }))) {
      throw ApiError.notFound('SBU not found');
    }
    return Department.findAll({
      where: { companyId },
      attributes: ['id', 'name', 'companyId'],
      order: [['name', 'ASC']],
      transaction,
    });
  });
}

const receiverQuery = z.strictObject({
  departmentId: z.coerce.number().pipe(id),
  employeeId: z.coerce.number().pipe(id).optional(),
});
/** Eligible receiving supervisors (D21) in the destination department. The server revalidates on save, submit, HR authorization, acceptance and completion. */
export function receivingSupervisors(userId: number, query: unknown) {
  const { departmentId, employeeId } = parse(receiverQuery, query);
  return withContext(userId, async (ctx, transaction) => {
    requireSupervisor(ctx);
    const me = ctx.actor;
    if (employeeId) {
      const subject = await Employee.findByPk(employeeId, { attributes: ['id', 'supervisorId'], transaction });
      if (subject?.supervisorId !== me.employee.id) {
        throw ApiError.forbidden('Choose one of your direct reports');
      }
    }
    const department = await Department.findByPk(departmentId, { transaction });
    if (!department) {
      throw ApiError.notFound('Department not found');
    }
    const people = await Employee.findAll({
      where: {
        departmentId,
        companyId: department.companyId,
        status: 'ACTIVE',
        id: { [Op.notIn]: [me.employee.id, ...(employeeId ? [employeeId] : [])] },
      },
      attributes: ['id', 'firstName', 'lastName', 'staffId', 'email', 'status', 'jobRoleId'],
      order: [['firstName', 'ASC']],
      transaction,
    });
    // D21: only employees with authoritative supervisory eligibility are offered; the server revalidates on every step.
    const eligible: Employee[] = [];
    for (const person of people) {
      if ((await supervisoryEligibility(person, transaction)).eligible) {
        eligible.push(person);
      }
    }
    return eligible.map((p) => ({ id: p.id, name: fullName(p), staffId: p.staffId }));
  });
}
