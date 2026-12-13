import { NextFunction, Request, Response } from 'express';
import { Op, Transaction } from 'sequelize';
import { ApiResponse } from '../../utils/api-response';
import { ApiError } from '../../utils/api-error';
import { db } from '../../db';
import { Department } from '../department/department.model';
import { JobRole } from '../job-role/job-role.model';
import { Employee } from '../employee/employee.model';
import { NotificationService } from '../notifications/notification.service';
import { KpiDefinition, KpiVersion, KpiVersionHistory } from './kpi.model';
import { kpiCompanyId } from './performance.auth';
import { validateKpiPayload } from './kpi.validators';

const todayLagos = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const versionInclude = [
  { model: Department, as: 'departments', attributes: ['id', 'name'], through: { attributes: [] } },
  { model: JobRole, as: 'roles', attributes: ['id', 'title'], through: { attributes: [] } },
  { model: Employee, as: 'owner', attributes: ['id', 'email', 'firstName', 'lastName'], required: false },
  { model: Employee, as: 'dataOwner', attributes: ['id', 'email', 'firstName', 'lastName'], required: false },
  { model: Employee, as: 'validator', attributes: ['id', 'email', 'firstName', 'lastName'], required: false },
];

const view = (version: any, definition?: any) => {
  const source = version.toJSON ? version.toJSON() : version;
  const def = definition || source.definition;
  return {
    ...source,
    id: def?.id ?? source.definitionId,
    definitionId: def?.id ?? source.definitionId,
    versionId: source.id,
    version: source.businessVersion,
    revision: source.recordVersion,
    organisationId: String(source.companyId),
    owner: source.ownerEmployeeId == null ? '' : String(source.ownerEmployeeId),
    dataOwner: source.dataOwnerEmployeeId == null ? '' : String(source.dataOwnerEmployeeId),
    validator: source.validatorEmployeeId == null ? '' : String(source.validatorEmployeeId),
    objectiveId: source.objectiveReference || '',
    departments: (source.departments || []).map((item: any) => item.name),
    roles: (source.roles || []).map((item: any) => item.title),
    grades: source.applicabilityGrades || [],
    effectiveDate: source.effectiveDate || null,
    active: source.status === 'ACTIVE',
  };
};

const loadVersion = async (companyId: number, definitionId: number, versionId: number, transaction?: Transaction) => {
  const version = await KpiVersion.findOne({
    where: { id: versionId, definitionId, companyId },
    include: versionInclude,
    transaction,
  });
  if (!version) throw ApiError.notFound('KPI version not found');
  return version;
};

const assertEmployeeCompany = async (id: number | null | undefined, companyId: number, transaction?: Transaction) => {
  if (id == null) return;
  const employee = await Employee.findOne({ where: { id, companyId }, attributes: ['id'], transaction });
  if (!employee) throw ApiError.badRequest('Referenced employee is outside the authorized company');
};

const resolveMappings = async (payload: any, companyId: number, transaction: Transaction) => {
  const departments = payload.departments?.length
    ? await Department.findAll({ where: { companyId, name: { [Op.in]: payload.departments } }, transaction })
    : [];
  if (departments.length !== (payload.departments || []).length)
    throw ApiError.badRequest('One or more departments are outside the authorized company');
  const roles = payload.roles?.length
    ? await JobRole.findAll({
        include: [{ model: Department, as: 'jobRoleDepartment', where: { companyId }, attributes: [] }],
        where: { title: { [Op.in]: payload.roles } },
        transaction,
      })
    : [];
  if (roles.length !== (payload.roles || []).length)
    throw ApiError.badRequest('One or more job roles are outside the authorized company');
  return { departments, roles };
};

const versionAttributes = (payload: any, companyId: number, definitionId: number, businessVersion: number) => ({
  definitionId,
  companyId,
  businessVersion,
  recordVersion: 1,
  status: 'DRAFT',
  effectiveDate: payload.effectiveDate || null,
  code: payload.code,
  name: payload.name,
  description: payload.description || null,
  purpose: payload.purpose || null,
  category: payload.category || null,
  unit: payload.unit || null,
  direction: payload.direction || null,
  frequency: payload.frequency || null,
  baseline: payload.baseline ?? null,
  threshold: payload.threshold ?? null,
  target: payload.target ?? null,
  rangeMax: payload.rangeMax ?? null,
  stretch: payload.stretch ?? null,
  defaultWeight: payload.defaultWeight ?? null,
  minScore: payload.minScore ?? 0,
  maxScore: payload.maxScore ?? 100,
  precision: payload.precision ?? 1,
  formula: payload.formula || null,
  aggregation: payload.aggregation || null,
  source: payload.source || null,
  sourceModule: payload.sourceModule || null,
  ownerEmployeeId: payload.owner || null,
  dataOwnerEmployeeId: payload.dataOwner || null,
  validatorEmployeeId: payload.validator || null,
  objectiveReference: payload.objectiveId || null,
  evidence: payload.evidence || null,
  evidenceTypes: payload.evidenceTypes || [],
  instructions: payload.instructions || null,
  policy: payload.policy || null,
  missing: payload.missing || null,
  zero: payload.zero || null,
  overachievement: payload.overachievement || null,
  customTarget: payload.customTarget || null,
  acknowledgement: payload.acknowledgement || null,
  approval: payload.approval || null,
  applicabilityGrades: payload.grades || [],
  createdAt: new Date(),
  updatedAt: new Date(),
  submittedByUserId: null,
  submittedAt: null,
  reviewedByUserId: null,
  reviewedAt: null,
  reviewComment: null,
  publishedByUserId: null,
  publishedAt: null,
});

const history = async (version: any, action: string, actor: number, comment: string | null, transaction: Transaction) =>
  KpiVersionHistory.create(
    {
      companyId: version.companyId,
      definitionId: version.definitionId,
      versionId: version.id,
      action,
      fromStatus: version._fromStatus || null,
      toStatus: version.status,
      actorUserId: actor,
      comment,
      recordVersion: version.recordVersion,
      createdAt: new Date(),
    },
    { transaction },
  );

export class KpiController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const companyId = await kpiCompanyId(req);
      const { page, rows } = req.pagination;
      const { status, category, search } = req.query;
      const where: any = { companyId };
      if (status) where.status = status;
      if (category) where.category = category;
      if (search)
        where[Op.or] = [
          { code: { [Op.like]: `%${search}%` } },
          { name: { [Op.like]: `%${search}%` } },
          { category: { [Op.like]: `%${search}%` } },
        ];
      const result = await KpiVersion.findAndCountAll({
        where,
        include: versionInclude,
        limit: rows,
        offset: (page - 1) * rows,
        order: [
          ['code', 'ASC'],
          ['businessVersion', 'DESC'],
        ],
        distinct: true,
      });
      res.json(
        ApiResponse({
          data: result.rows.map((item) => view(item)),
          pagination: { total: result.count, page, rows, pages: Math.ceil(result.count / rows) },
          message: 'KPIs fetched successfully',
        }),
      );
    } catch (error) {
      next(error);
    }
  }

  static async detail(req: Request, res: Response, next: NextFunction) {
    try {
      const companyId = await kpiCompanyId(req);
      const definition = await KpiDefinition.findOne({
        where: { id: Number(req.params.id), companyId },
        include: [{ model: KpiVersion, as: 'versions', include: versionInclude, order: [['businessVersion', 'DESC']] }],
      });
      if (!definition) throw ApiError.notFound('KPI definition not found');
      const versions = (definition as any).versions || [];
      const events = await KpiVersionHistory.findAll({
        where: { definitionId: definition.id, companyId },
        order: [['createdAt', 'ASC']],
      });
      res.json(
        ApiResponse({
          data: {
            definition: {
              id: definition.id,
              code: definition.code,
              latestBusinessVersion: definition.latestBusinessVersion,
              effectiveVersionId: definition.effectiveVersionId,
            },
            versions: versions.map((item: any) => view(item, definition)),
            history: events,
          },
          message: 'KPI details fetched successfully',
        }),
      );
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const companyId = await kpiCompanyId(req);
      const actor = req.user!.id;
      const payload = validateKpiPayload(req.body);
      const created = await db.transaction(async (transaction) => {
        const existing = await KpiDefinition.findOne({ where: { companyId, code: payload.code }, transaction });
        if (existing) throw ApiError.conflict('KPI code is already in use for this company');
        await assertEmployeeCompany(payload.owner, companyId, transaction);
        await assertEmployeeCompany(payload.dataOwner, companyId, transaction);
        await assertEmployeeCompany(payload.validator, companyId, transaction);
        const definition = await KpiDefinition.create(
          { companyId, code: payload.code, latestBusinessVersion: 1, effectiveVersionId: null, createdByUserId: actor },
          { transaction },
        );
        const { departments, roles } = await resolveMappings(payload, companyId, transaction);
        const version = await KpiVersion.create(versionAttributes(payload, companyId, definition.id, 1) as any, { transaction });
        await (version as any).setDepartments(departments, { transaction });
        await (version as any).setRoles(roles, { transaction });
        await history(version, 'CREATED', actor, null, transaction);
        return { definition, version };
      });
      res
        .status(201)
        .json(ApiResponse({ data: view(created.version, created.definition), message: 'KPI draft created successfully' }));
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const companyId = await kpiCompanyId(req);
      const actor = req.user!.id;
      const payload = validateKpiPayload(req.body);
      const expected = Number(req.body.expectedRecordVersion);
      const result = await db.transaction(async (transaction) => {
        const version = await loadVersion(companyId, Number(req.params.id), Number(req.params.versionId), transaction);
        if (!['DRAFT', 'RETURNED'].includes(version.status)) throw ApiError.conflict('Only draft or returned KPIs can be edited');
        if (version.recordVersion !== expected) throw ApiError.conflict('This KPI changed. Reopen the latest version.');
        await assertEmployeeCompany(payload.owner, companyId, transaction);
        await assertEmployeeCompany(payload.dataOwner, companyId, transaction);
        await assertEmployeeCompany(payload.validator, companyId, transaction);
        const { departments, roles } = await resolveMappings(payload, companyId, transaction);
        const before = version.status;
        Object.assign(version, versionAttributes(payload, companyId, version.definitionId, version.businessVersion), {
          status: before,
          recordVersion: version.recordVersion + 1,
        });
        await version.save({ transaction });
        await (version as any).setDepartments(departments, { transaction });
        await (version as any).setRoles(roles, { transaction });
        (version as any)._fromStatus = before;
        await history(version, 'EDITED', actor, null, transaction);
        return version;
      });
      res.json(ApiResponse({ data: view(result), message: 'KPI draft saved successfully' }));
    } catch (error) {
      next(error);
    }
  }

  static async submit(req: Request, res: Response, next: NextFunction) {
    return KpiController.transition(req, res, next, 'SUBMIT');
  }
  static async returnForCorrection(req: Request, res: Response, next: NextFunction) {
    return KpiController.transition(req, res, next, 'RETURN');
  }
  static async publish(req: Request, res: Response, next: NextFunction) {
    return KpiController.transition(req, res, next, 'PUBLISH');
  }
  static async deactivate(req: Request, res: Response, next: NextFunction) {
    return KpiController.transition(req, res, next, 'DEACTIVATE');
  }
  static async archive(req: Request, res: Response, next: NextFunction) {
    return KpiController.transition(req, res, next, 'ARCHIVE');
  }

  private static async transition(req: Request, res: Response, next: NextFunction, action: string) {
    try {
      const companyId = await kpiCompanyId(req);
      const actor = req.user!.id;
      const version = await loadVersion(companyId, Number(req.params.id), Number(req.params.versionId));
      const expected = Number(req.body.expectedRecordVersion);
      if (version.recordVersion !== expected) throw ApiError.conflict('This KPI changed. Reopen the latest version.');
      // eslint-disable-next-line sonarjs/cognitive-complexity
      const result = await db.transaction(async (transaction) => {
        const current = await loadVersion(companyId, version.definitionId, version.id, transaction);
        const from = current.status;
        if (action === 'SUBMIT') {
          if (!['DRAFT', 'RETURNED'].includes(from))
            throw ApiError.conflict('This KPI cannot be submitted from its current state');
          current.status = 'PENDING_APPROVAL';
          current.submittedByUserId = actor;
          current.submittedAt = new Date();
          current.recordVersion += 1;
        }
        if (action === 'RETURN') {
          if (from !== 'PENDING_APPROVAL' || current.submittedByUserId === actor)
            throw ApiError.forbidden('Independent review is required');
          const comment = String(req.body.comment || '').trim();
          if (!comment) throw ApiError.badRequest('Correction instructions are required');
          current.status = 'RETURNED';
          current.reviewedByUserId = actor;
          current.reviewedAt = new Date();
          current.reviewComment = comment;
          current.recordVersion += 1;
        }
        if (action === 'PUBLISH') {
          if (from !== 'PENDING_APPROVAL' || current.submittedByUserId === actor)
            throw ApiError.forbidden('Independent review is required');
          validateKpiPayload(view(current));
          if (!current.effectiveDate) throw ApiError.badRequest('Effective date is required before publication');
          const siblings = await KpiVersion.findAll({
            where: {
              definitionId: current.definitionId,
              companyId,
              status: { [Op.in]: ['ACTIVE', 'SCHEDULED'] },
              id: { [Op.ne]: current.id },
            },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          const effective = String(current.effectiveDate);
          if (siblings.some((item) => item.effectiveDate && String(item.effectiveDate) === effective))
            throw ApiError.conflict('An effective published version already exists for this date');
          const future = effective > todayLagos();
          if (future && siblings.some((item) => item.status === 'SCHEDULED'))
            throw ApiError.conflict('A future published version already exists');
          if (!future) {
            for (const sibling of siblings.filter((item) => item.status === 'ACTIVE')) {
              sibling.status = 'SUPERSEDED';
              sibling.recordVersion += 1;
              await sibling.save({ transaction });
            }
            const definition = await KpiDefinition.findByPk(current.definitionId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!definition) throw ApiError.notFound('KPI definition not found');
            definition.effectiveVersionId = current.id;
            await definition.save({ transaction });
            current.status = 'ACTIVE';
          } else current.status = 'SCHEDULED';
          current.publishedByUserId = actor;
          current.publishedAt = new Date();
          current.reviewedByUserId = actor;
          current.reviewedAt = new Date();
          current.recordVersion += 1;
        }
        if (action === 'DEACTIVATE') {
          if (!['ACTIVE', 'SCHEDULED'].includes(from))
            throw ApiError.conflict('This KPI cannot be deactivated from its current state');
          current.status = 'INACTIVE';
          current.recordVersion += 1;
        }
        if (action === 'ARCHIVE') {
          if (!['INACTIVE', 'DRAFT', 'RETURNED'].includes(from))
            throw ApiError.conflict('Published KPI versions cannot be archived');
          current.status = 'ARCHIVED';
          current.recordVersion += 1;
        }
        (current as any)._fromStatus = from;
        await current.save({ transaction });
        await history(current, action, actor, req.body.comment || null, transaction);
        if (action === 'SUBMIT')
          NotificationService.notifyAfterCommit(transaction, 'KPI_SUBMITTED', {
            kpiVersionId: current.id,
            code: current.code,
            companyId,
            submittedByUserId: actor,
            submittedAt: current.submittedAt,
          });
        if (action === 'RETURN')
          NotificationService.notifyAfterCommit(transaction, 'KPI_RETURNED', {
            kpiVersionId: current.id,
            code: current.code,
            submittingUserId: current.submittedByUserId,
            actorUserId: actor,
            reviewedAt: current.reviewedAt,
          });
        if (action === 'PUBLISH')
          NotificationService.notifyAfterCommit(transaction, 'KPI_PUBLISHED', {
            kpiVersionId: current.id,
            code: current.code,
            submittingUserId: current.submittedByUserId,
            actorUserId: actor,
            publishedAt: current.publishedAt,
          });
        return current;
      });
      res.json(ApiResponse({ data: view(result), message: `KPI ${action.toLowerCase()} successful` }));
    } catch (error) {
      next(error);
    }
  }

  static async createVersion(req: Request, res: Response, next: NextFunction) {
    try {
      const companyId = await kpiCompanyId(req);
      const actor = req.user!.id;
      const result = await db.transaction(async (transaction) => {
        const definition = await KpiDefinition.findOne({
          where: { id: Number(req.params.id), companyId },
          include: [{ model: KpiVersion, as: 'versions', include: versionInclude }],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!definition) throw ApiError.notFound('KPI definition not found');
        const versions: any[] = (definition as any).versions || [];
        if (versions.some((item) => ['DRAFT', 'RETURNED', 'PENDING_APPROVAL', 'SCHEDULED'].includes(item.status)))
          throw ApiError.conflict('A working KPI version already exists');
        const source = [...versions].sort((a, b) => b.businessVersion - a.businessVersion)[0];
        const nextVersion = source.businessVersion + 1;
        const copy = source.toJSON();
        delete copy.id;
        delete copy.createdAt;
        delete copy.updatedAt;
        Object.assign(copy, {
          definitionId: definition.id,
          companyId,
          businessVersion: nextVersion,
          recordVersion: 1,
          status: 'DRAFT',
          submittedByUserId: null,
          submittedAt: null,
          reviewedByUserId: null,
          reviewedAt: null,
          reviewComment: null,
          publishedByUserId: null,
          publishedAt: null,
        });
        const created = await KpiVersion.create(copy, { transaction });
        await (created as any).setDepartments((source as any).departments || [], { transaction });
        await (created as any).setRoles((source as any).roles || [], { transaction });
        const full = await loadVersion(companyId, definition.id, created.id, transaction);
        await history(created, 'VERSION_CREATED', actor, null, transaction);
        return full;
      });
      res.status(201).json(ApiResponse({ data: view(result), message: 'New KPI draft version created' }));
    } catch (error) {
      next(error);
    }
  }
}
