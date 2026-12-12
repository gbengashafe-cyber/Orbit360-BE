import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';

export class JobRoleChangeRequest extends Model<
  InferAttributes<JobRoleChangeRequest>,
  InferCreationAttributes<JobRoleChangeRequest>
> {
  declare id: CreationOptional<number>;
  declare jobRoleId: number | null;
  declare requestedBy: number;
  declare reviewedBy: CreationOptional<number | null>;
  declare actionType: 'CREATE' | 'UPDATE';
  declare requestStatus: CreationOptional<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'>;
  declare title: string;
  declare description: string | null;
  declare departmentId: number;
  declare isActive: boolean;
  declare permissions: string[];
  declare originalStateHash: string | null;
  declare reviewerComment: CreationOptional<string | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

JobRoleChangeRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    jobRoleId: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'job_roles', key: 'id' } },
    requestedBy: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
    actionType: { type: DataTypes.ENUM('CREATE', 'UPDATE'), allowNull: false },
    requestStatus: {
      type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      allowNull: false,
      defaultValue: 'PENDING_APPROVAL',
    },
    title: { type: DataTypes.STRING(100), allowNull: false },
    description: { type: DataTypes.STRING(100), allowNull: true },
    departmentId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'departments', key: 'id' } },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false },
    permissions: { type: DataTypes.JSON, allowNull: false },
    originalStateHash: { type: DataTypes.STRING(64), allowNull: true },
    reviewerComment: { type: DataTypes.TEXT, allowNull: true },
    reviewedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize: db, tableName: 'job_role_change_requests', timestamps: true },
);
