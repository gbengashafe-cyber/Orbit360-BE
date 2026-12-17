import { DataTypes, Model, ModelStatic, Transaction } from 'sequelize';
import { db } from '../../db';
import { Employee } from '../employee/employee.model';
import { User } from '../users/user.model';
import { Department } from '../department/department.model';
import { Company } from '../company/company.model';
import { JobRole } from '../job-role/job-role.model';

const id = { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true };
const required = () => ({ type: DataTypes.INTEGER, allowNull: false });
const str = (length = 120) => ({ type: DataTypes.STRING(length), allowNull: false });
const date = () => ({ type: DataTypes.DATEONLY, allowNull: false });
const active = () => ({ type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true });
const define = (tableName: string, fields: Record<string, unknown>): ModelStatic<Model> =>
  db.define(tableName, { id, ...fields } as never, { tableName, underscored: true, timestamps: true });

export const movementCategory = define('sm_categories', {
  code: str(60),
  name: str(),
  active: active(),
  settings: DataTypes.JSON,
});
const organization = (table: string) => define(table, { companyId: required(), code: str(60), name: str(), active: active() });
export const movementLegalEntity = organization('sm_legal_entities');
export const movementBranch = organization('sm_branches');
export const movementLocation = organization('sm_locations');
export const movementGrade = organization('sm_grades');
export const movementCostCentre = organization('sm_cost_centres');
export const movementPosition = define('sm_positions', {
  departmentId: required(),
  jobRoleId: required(),
  code: str(60),
  name: str(),
  active: active(),
});
export const movementHeadcount = define('sm_headcounts', {
  departmentId: required(),
  positionId: required(),
  approvedCount: required(),
  effectiveFrom: date(),
  effectiveTo: DataTypes.DATEONLY,
});
export const movementWorkflow = define('sm_workflows', {
  companyId: DataTypes.INTEGER,
  categoryId: required(),
  name: str(),
  active: active(),
});
export const movementWorkflowVersion = define('sm_workflow_versions', {
  workflowId: required(),
  version: required(),
  status: str(16),
  settings: DataTypes.JSON,
});
export const movementApprovalStage = define('sm_approval_stages', {
  versionId: required(),
  stageOrder: required(),
  stageCode: str(40),
  authority: str(60),
  scope: str(30),
  mandatory: active(),
  settings: DataTypes.JSON,
});
export const movementRequest = define('sm_requests', {
  employeeId: required(),
  categoryId: DataTypes.INTEGER,
  workflowVersionId: DataTypes.INTEGER,
  initiatedBy: required(),
  status: str(40),
  effectiveDate: DataTypes.DATEONLY,
  revision: required(),
});
export const movementAssignmentSnapshot = define('sm_assignment_snapshots', {
  requestId: required(),
  kind: str(12),
  assignment: { type: DataTypes.JSON, allowNull: false },
});
export const movementApprovalDecision = define('sm_approval_decisions', {
  requestId: required(),
  // Legacy decisions reference a configurable stage; revised decisions use stageCode and approvalCycle.
  stageId: DataTypes.INTEGER,
  stageCode: DataTypes.STRING(40),
  approvalCycle: DataTypes.INTEGER,
  actorUserId: required(),
  decision: str(40),
  notes: DataTypes.TEXT,
  requestRevision: DataTypes.INTEGER,
  evidence: DataTypes.JSON,
});
export const movementRequestDetail = define('sm_request_details', {
  companyId: required(),
  currentDepartmentId: required(),
  proposedDepartmentId: DataTypes.INTEGER,
  hrUserId: DataTypes.INTEGER,
  currentSupervisorId: DataTypes.INTEGER,
  receivingSupervisorId: DataTypes.INTEGER,
  proposedCompanyId: DataTypes.INTEGER,
  reference: DataTypes.STRING(40),
  path: str(32),
  form: DataTypes.JSON,
  routing: DataTypes.JSON,
});
movementRequestDetail.belongsTo(movementRequest, { foreignKey: 'id', as: 'request' });
export const movementHodAssignment = define('sm_hod_assignments', {
  departmentId: required(),
  employeeId: required(),
  startsOn: date(),
  endsOn: DataTypes.DATEONLY,
  acting: { type: DataTypes.BOOLEAN, defaultValue: false },
  active: active(),
});
export const movementDelegation = define('sm_delegations', {
  hodAssignmentId: DataTypes.INTEGER,
  approverAssignmentId: DataTypes.INTEGER,
  principalUserId: required(),
  delegateUserId: required(),
  departmentId: required(),
  scope: str(60),
  startsOn: date(),
  endsOn: date(),
  active: active(),
});

for (const model of [movementLegalEntity, movementBranch, movementLocation, movementGrade, movementCostCentre]) {
  model.belongsTo(Company, { foreignKey: 'companyId' });
}
movementPosition.belongsTo(Department, { foreignKey: 'departmentId' });
movementPosition.belongsTo(JobRole, { foreignKey: 'jobRoleId' });
movementHeadcount.belongsTo(Department, { foreignKey: 'departmentId' });
movementHeadcount.belongsTo(movementPosition, { foreignKey: 'positionId' });
movementWorkflow.belongsTo(movementCategory, { foreignKey: 'categoryId' });
movementWorkflow.hasMany(movementWorkflowVersion, { foreignKey: 'workflowId', as: 'versions' });
movementWorkflowVersion.belongsTo(movementWorkflow, { foreignKey: 'workflowId' });
movementWorkflowVersion.hasMany(movementApprovalStage, { foreignKey: 'versionId', as: 'stages' });
movementApprovalStage.belongsTo(movementWorkflowVersion, { foreignKey: 'versionId' });
movementRequest.belongsTo(Employee, { foreignKey: 'employeeId' });
movementRequest.belongsTo(User, { foreignKey: 'initiatedBy', as: 'initiator' });
movementRequest.belongsTo(movementCategory, { foreignKey: 'categoryId' });
movementRequest.belongsTo(movementWorkflowVersion, { foreignKey: 'workflowVersionId' });
movementRequest.hasMany(movementAssignmentSnapshot, { foreignKey: 'requestId', as: 'snapshots' });
movementRequest.hasMany(movementApprovalDecision, { foreignKey: 'requestId', as: 'decisions' });
movementAssignmentSnapshot.belongsTo(movementRequest, { foreignKey: 'requestId' });
movementApprovalDecision.belongsTo(movementRequest, { foreignKey: 'requestId' });
movementApprovalDecision.belongsTo(movementApprovalStage, { foreignKey: 'stageId' });
movementApprovalDecision.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });
movementHodAssignment.belongsTo(Department, { foreignKey: 'departmentId' });
movementHodAssignment.belongsTo(Employee, { foreignKey: 'employeeId' });
movementDelegation.belongsTo(Department, { foreignKey: 'departmentId' });
movementDelegation.belongsTo(User, { foreignKey: 'principalUserId', as: 'principal' });
movementDelegation.belongsTo(User, { foreignKey: 'delegateUserId', as: 'delegate' });

export const movementApproverAssignment = define('sm_approver_assignments', {
  companyId: required(),
  departmentId: DataTypes.INTEGER,
  userId: required(),
  authority: str(60),
  startsOn: date(),
  endsOn: DataTypes.DATEONLY,
  active: active(),
});
/** D20: explicit HR organizational scope. companyId NULL is a deliberately granted group-wide scope. */
export const movementHrScope = define('sm_hr_scopes', {
  userId: required(),
  authority: str(16),
  companyId: DataTypes.INTEGER,
  startsOn: date(),
  endsOn: DataTypes.DATEONLY,
  active: active(),
  grantedBy: required(),
  revokedBy: DataTypes.INTEGER,
});
movementHrScope.belongsTo(User, { foreignKey: 'userId', as: 'user' });
movementHrScope.belongsTo(Company, { foreignKey: 'companyId' });
/** Revision 3 (D5, D6): resumption evidence; one row per completed movement (request_id is the key). */
export const movementResumption = db.define(
  'sm_resumptions',
  {
    requestId: { type: DataTypes.INTEGER, primaryKey: true },
    expectedDate: date(),
    actualDate: date(),
    confirmedByUserId: required(),
    confirmedByEmployeeId: required(),
    confirmedAt: { type: DataTypes.DATE, allowNull: false },
    lateReason: DataTypes.TEXT,
    dateAuthorizationId: DataTypes.INTEGER,
    payrollPeriod: DataTypes.STRING(7),
  } as never,
  { tableName: 'sm_resumptions', underscored: true, timestamps: true },
);
export const movementAudit = define('sm_audit_events', {
  actorUserId: required(),
  resource: str(64),
  recordId: required(),
  action: str(40),
  changes: { type: DataTypes.JSON, allowNull: false },
});

const protectedWrite = () => {
  throw new Error('Protected Staff Movement history');
};
for (const model of [
  movementAudit,
  movementWorkflowVersion,
  movementApprovalStage,
  movementRequest,
  movementAssignmentSnapshot,
  movementHrScope,
  movementResumption,
  movementApprovalDecision,
]) {
  model.beforeDestroy(protectedWrite);
  model.beforeBulkDestroy(protectedWrite);
  model.beforeBulkUpdate(protectedWrite);
  model.addHook('beforeUpsert', protectedWrite);
  model.beforeBulkCreate((_rows, options) => {
    if (options.updateOnDuplicate) {
      protectedWrite();
    }
  });
}
for (const model of [
  movementAudit,
  movementApprovalStage,
  movementAssignmentSnapshot,
  movementApprovalDecision,
  movementResumption,
]) {
  model.beforeUpdate(protectedWrite);
}

async function requireDraftStages(stages: Model[], transaction?: Transaction | null) {
  if (!transaction) {
    throw new Error('Stage creation requires a transaction');
  }
  for (const versionId of new Set(stages.map((row) => Number(row.get('versionId'))))) {
    const version = await movementWorkflowVersion.findByPk(versionId, { transaction, lock: transaction.LOCK.UPDATE });
    if (
      version?.get('status') !== 'DRAFT' ||
      (await movementRequest.count({ where: { workflowVersionId: versionId }, transaction }))
    ) {
      protectedWrite();
    }
  }
}
movementApprovalStage.beforeCreate((row, { transaction }) => requireDraftStages([row], transaction));
movementApprovalStage.beforeBulkCreate((rows, { transaction }) => requireDraftStages(rows, transaction));
const lifecycleWrites = new WeakSet<Model>();

// Preserve the existing module export names while model values use the backend's
// required camelCase variable convention internally.
export {
  movementApprovalDecision as MovementApprovalDecision,
  movementApprovalStage as MovementApprovalStage,
  movementApproverAssignment as MovementApproverAssignment,
  movementAssignmentSnapshot as MovementAssignmentSnapshot,
  movementAudit as MovementAudit,
  movementBranch as MovementBranch,
  movementCategory as MovementCategory,
  movementCostCentre as MovementCostCentre,
  movementDelegation as MovementDelegation,
  movementGrade as MovementGrade,
  movementHeadcount as MovementHeadcount,
  movementHodAssignment as MovementHodAssignment,
  movementHrScope as MovementHrScope,
  movementLegalEntity as MovementLegalEntity,
  movementLocation as MovementLocation,
  movementPosition as MovementPosition,
  movementRequest as MovementRequest,
  movementRequestDetail as MovementRequestDetail,
  movementResumption as MovementResumption,
  movementWorkflow as MovementWorkflow,
  movementWorkflowVersion as MovementWorkflowVersion,
};

movementWorkflowVersion.beforeUpdate((row) => {
  if (!lifecycleWrites.has(row) || (row.changed() || []).some((key) => !['status', 'updatedAt'].includes(key))) {
    protectedWrite();
  }
});
export async function changeVersionStatus(row: Model, status: 'ACTIVE' | 'RETIRED', transaction: Transaction) {
  if (row.get('status') !== (status === 'ACTIVE' ? 'DRAFT' : 'ACTIVE')) {
    protectedWrite();
  }
  lifecycleWrites.add(row);
  try {
    return await row.update({ status }, { transaction });
  } finally {
    lifecycleWrites.delete(row);
  }
}

movementWorkflowVersion.beforeCreate((row) => {
  if (row.get('status') !== 'DRAFT') {
    protectedWrite();
  }
});
movementWorkflowVersion.beforeBulkCreate(protectedWrite);
movementRequest.beforeUpdate(protectedWrite);
movementRequest.beforeBulkCreate(protectedWrite);
movementRequest.beforeCreate(async (row, { transaction }) => {
  if (!transaction || row.get('status') !== 'DRAFT' || row.get('revision') !== 1) {
    protectedWrite();
  }
  if (row.get('workflowVersionId') == null) {
    return;
  }
  const version = await movementWorkflowVersion.findByPk(Number(row.get('workflowVersionId')), { transaction, lock: true });
  if (version?.get('status') !== 'ACTIVE') {
    protectedWrite();
  }
  const workflow = await movementWorkflow.findByPk(Number(version?.get('workflowId')), { transaction });
  const employee = await Employee.findByPk(Number(row.get('employeeId')), { transaction });
  if (!employee || (workflow?.get('companyId') != null && workflow.get('companyId') !== employee.companyId)) {
    protectedWrite();
  }
  if (!workflow?.get('active') || workflow.get('categoryId') !== row.get('categoryId')) {
    protectedWrite();
  }
});
