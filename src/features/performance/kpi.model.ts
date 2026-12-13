import { CreationOptional, DataTypes, ForeignKey, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import { User } from '../users/user.model';
import { Employee } from '../employee/employee.model';
import { Company } from '../company/company.model';
import { Department } from '../department/department.model';
import { JobRole } from '../job-role/job-role.model';

export const KPI_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'RETURNED',
  'ACTIVE',
  'SCHEDULED',
  'INACTIVE',
  'ARCHIVED',
  'SUPERSEDED',
] as const;
export type KpiStatus = (typeof KPI_STATUSES)[number];

export class KpiDefinition extends Model<InferAttributes<KpiDefinition>, InferCreationAttributes<KpiDefinition>> {
  declare id: CreationOptional<number>;
  declare companyId: ForeignKey<Company['id']>;
  declare code: string;
  declare latestBusinessVersion: number;
  declare effectiveVersionId: CreationOptional<number | null>;
  declare createdByUserId: ForeignKey<User['id']>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export class KpiVersion extends Model<InferAttributes<KpiVersion>, InferCreationAttributes<KpiVersion>> {
  declare id: CreationOptional<number>;
  declare definitionId: ForeignKey<KpiDefinition['id']>;
  declare companyId: ForeignKey<Company['id']>;
  declare businessVersion: number;
  declare recordVersion: number;
  declare status: KpiStatus;
  declare effectiveDate: CreationOptional<string | null>;
  declare code: string;
  declare name: string;
  declare description: CreationOptional<string | null>;
  declare purpose: CreationOptional<string | null>;
  declare category: CreationOptional<string | null>;
  declare unit: CreationOptional<string | null>;
  declare direction: CreationOptional<string | null>;
  declare frequency: CreationOptional<string | null>;
  declare baseline: CreationOptional<number | null>;
  declare threshold: CreationOptional<number | null>;
  declare target: CreationOptional<number | null>;
  declare rangeMax: CreationOptional<number | null>;
  declare stretch: CreationOptional<number | null>;
  declare defaultWeight: CreationOptional<number | null>;
  declare minScore: number;
  declare maxScore: number;
  declare precision: number;
  declare formula: CreationOptional<string | null>;
  declare aggregation: CreationOptional<string | null>;
  declare source: CreationOptional<string | null>;
  declare sourceModule: CreationOptional<string | null>;
  declare ownerEmployeeId: CreationOptional<ForeignKey<Employee['id']> | null>;
  declare dataOwnerEmployeeId: CreationOptional<ForeignKey<Employee['id']> | null>;
  declare validatorEmployeeId: CreationOptional<ForeignKey<Employee['id']> | null>;
  declare objectiveReference: CreationOptional<string | null>;
  declare evidence: CreationOptional<string | null>;
  declare evidenceTypes: CreationOptional<string[] | null>;
  declare instructions: CreationOptional<string | null>;
  declare policy: CreationOptional<string | null>;
  declare missing: CreationOptional<string | null>;
  declare zero: CreationOptional<string | null>;
  declare overachievement: CreationOptional<string | null>;
  declare customTarget: CreationOptional<string | null>;
  declare acknowledgement: CreationOptional<string | null>;
  declare approval: CreationOptional<string | null>;
  declare applicabilityGrades: CreationOptional<string[] | null>;
  declare submittedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare submittedAt: CreationOptional<Date | null>;
  declare reviewedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare reviewComment: CreationOptional<string | null>;
  declare publishedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare publishedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
  declare departments?: Department[];
  declare roles?: JobRole[];
}

export class KpiVersionHistory extends Model<InferAttributes<KpiVersionHistory>, InferCreationAttributes<KpiVersionHistory>> {
  declare id: CreationOptional<number>;
  declare companyId: ForeignKey<Company['id']>;
  declare definitionId: ForeignKey<KpiDefinition['id']>;
  declare versionId: ForeignKey<KpiVersion['id']>;
  declare action: string;
  declare fromStatus: CreationOptional<string | null>;
  declare toStatus: string;
  declare actorUserId: ForeignKey<User['id']>;
  declare comment: CreationOptional<string | null>;
  declare recordVersion: number;
  declare createdAt: CreationOptional<Date>;
}

const KpiVersionDepartment = db.define(
  'KpiVersionDepartment',
  {},
  {
    tableName: 'performance_kpi_version_departments',
    timestamps: false,
  },
);
const KpiVersionRole = db.define(
  'KpiVersionRole',
  {},
  {
    tableName: 'performance_kpi_version_roles',
    timestamps: false,
  },
);

const numeric = () => ({ type: DataTypes.DECIMAL(18, 6), allowNull: true });
const versionFields = {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  definitionId: { type: DataTypes.BIGINT, allowNull: false },
  companyId: { type: DataTypes.INTEGER, allowNull: false },
  businessVersion: { type: DataTypes.INTEGER, allowNull: false },
  recordVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'DRAFT' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: true },
  code: { type: DataTypes.STRING(100), allowNull: false },
  name: { type: DataTypes.STRING(255), allowNull: false },
  description: { type: DataTypes.TEXT },
  purpose: { type: DataTypes.TEXT },
  category: { type: DataTypes.STRING(100) },
  unit: { type: DataTypes.STRING(100) },
  direction: { type: DataTypes.STRING(64) },
  frequency: { type: DataTypes.STRING(64) },
  baseline: numeric(),
  threshold: numeric(),
  target: numeric(),
  rangeMax: numeric(),
  stretch: numeric(),
  defaultWeight: { type: DataTypes.DECIMAL(7, 4), allowNull: true },
  minScore: { type: DataTypes.DECIMAL(7, 4), allowNull: false, defaultValue: 0 },
  maxScore: { type: DataTypes.DECIMAL(7, 4), allowNull: false, defaultValue: 100 },
  precision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  formula: { type: DataTypes.STRING(100) },
  aggregation: { type: DataTypes.STRING(64) },
  source: { type: DataTypes.STRING(100) },
  sourceModule: { type: DataTypes.STRING(100) },
  ownerEmployeeId: { type: DataTypes.INTEGER },
  dataOwnerEmployeeId: { type: DataTypes.INTEGER },
  validatorEmployeeId: { type: DataTypes.INTEGER },
  objectiveReference: { type: DataTypes.STRING(191) },
  evidence: { type: DataTypes.STRING(8) },
  evidenceTypes: { type: DataTypes.JSON },
  instructions: { type: DataTypes.TEXT },
  policy: { type: DataTypes.STRING(100) },
  missing: { type: DataTypes.STRING(64) },
  zero: { type: DataTypes.STRING(64) },
  overachievement: { type: DataTypes.STRING(8) },
  customTarget: { type: DataTypes.STRING(8) },
  acknowledgement: { type: DataTypes.STRING(8) },
  approval: { type: DataTypes.STRING(100) },
  applicabilityGrades: { type: DataTypes.JSON },
  submittedByUserId: { type: DataTypes.INTEGER },
  submittedAt: { type: DataTypes.DATE },
  reviewedByUserId: { type: DataTypes.INTEGER },
  reviewedAt: { type: DataTypes.DATE },
  reviewComment: { type: DataTypes.TEXT },
  publishedByUserId: { type: DataTypes.INTEGER },
  publishedAt: { type: DataTypes.DATE },
  createdAt: DataTypes.DATE,
  updatedAt: DataTypes.DATE,
};

KpiDefinition.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    companyId: { type: DataTypes.INTEGER, allowNull: false },
    code: { type: DataTypes.STRING(100), allowNull: false },
    latestBusinessVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    effectiveVersionId: { type: DataTypes.BIGINT },
    createdByUserId: { type: DataTypes.INTEGER, allowNull: false },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize: db, modelName: 'KpiDefinition', tableName: 'performance_kpi_definitions', timestamps: true },
);
KpiVersion.init(versionFields as any, {
  sequelize: db,
  modelName: 'KpiVersion',
  tableName: 'performance_kpi_versions',
  timestamps: true,
});
KpiVersionHistory.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    companyId: { type: DataTypes.INTEGER, allowNull: false },
    definitionId: { type: DataTypes.BIGINT, allowNull: false },
    versionId: { type: DataTypes.BIGINT, allowNull: false },
    action: { type: DataTypes.STRING(32), allowNull: false },
    fromStatus: { type: DataTypes.STRING(32) },
    toStatus: { type: DataTypes.STRING(32), allowNull: false },
    actorUserId: { type: DataTypes.INTEGER, allowNull: false },
    comment: { type: DataTypes.TEXT },
    recordVersion: { type: DataTypes.INTEGER, allowNull: false },
    createdAt: { type: DataTypes.DATE, allowNull: false },
  },
  { sequelize: db, modelName: 'KpiVersionHistory', tableName: 'performance_kpi_version_history', timestamps: false },
);

KpiDefinition.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
KpiDefinition.hasMany(KpiVersion, { foreignKey: 'definitionId', as: 'versions' });
KpiVersion.belongsTo(KpiDefinition, { foreignKey: 'definitionId', as: 'definition' });
KpiVersion.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
KpiVersion.belongsTo(Employee, { foreignKey: 'ownerEmployeeId', as: 'owner' });
KpiVersion.belongsTo(Employee, { foreignKey: 'dataOwnerEmployeeId', as: 'dataOwner' });
KpiVersion.belongsTo(Employee, { foreignKey: 'validatorEmployeeId', as: 'validator' });
KpiVersion.belongsToMany(Department, {
  through: KpiVersionDepartment,
  foreignKey: 'versionId',
  otherKey: 'departmentId',
  as: 'departments',
});
KpiVersion.belongsToMany(JobRole, {
  through: KpiVersionRole,
  foreignKey: 'versionId',
  otherKey: 'jobRoleId',
  as: 'roles',
});
KpiVersionHistory.belongsTo(KpiDefinition, { foreignKey: 'definitionId', as: 'definition' });
KpiVersionHistory.belongsTo(KpiVersion, { foreignKey: 'versionId', as: 'version' });
