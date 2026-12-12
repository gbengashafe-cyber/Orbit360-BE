import { CreationOptional, DataTypes, ForeignKey, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import { JobRole } from '../job-role/job-role.model';

export class Permission extends Model<InferAttributes<Permission>, InferCreationAttributes<Permission>> {
  declare code: string;
  declare description: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Permission.init(
  {
    code: {
      type: DataTypes.STRING(50),
      primaryKey: true,
      allowNull: false,
    },
    description: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize: db,
    tableName: 'permissions',
    timestamps: true,
  },
);

class JobRolePermissions extends Model<InferAttributes<JobRolePermissions>, InferCreationAttributes<JobRolePermissions>> {
  declare id: CreationOptional<number>;
  declare jobRoleId: ForeignKey<JobRole['id']>;
  declare permission: ForeignKey<Permission['code']>;
}

JobRolePermissions.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    jobRoleId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    permission: {
      type: DataTypes.STRING(50),
      allowNull: false,
      references: { model: Permission, key: 'code' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
  },
  {
    sequelize: db,
    tableName: 'job_role_permissions',
    indexes: [
      {
        unique: true,
        fields: ['job_role_id', 'permission'],
      },
    ],
    timestamps: true,
  },
);

JobRolePermissions.belongsTo(JobRole, { foreignKey: 'jobRoleId', as: 'roleObj' });
JobRole.hasMany(JobRolePermissions, { foreignKey: 'jobRoleId', as: 'permissions' });
JobRolePermissions.belongsTo(Permission, { foreignKey: 'permission', targetKey: 'code', as: 'permissionDetails' });
Permission.hasMany(JobRolePermissions, { foreignKey: 'permission', sourceKey: 'code', as: 'jobRoleGrants' });

export { JobRolePermissions };
