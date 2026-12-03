import { CreationOptional, DataTypes, ForeignKey, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import type { Employee } from '../employee/employee.model';
import { permissionSetOptions, profileTypeOptions, userStatusOptions, User } from './user.model';

const requestStatuses = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'] as const;

export class UserChangeRequest extends Model<InferAttributes<UserChangeRequest>, InferCreationAttributes<UserChangeRequest>> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<User['id']> | null;
  declare actionType: CreationOptional<'CREATE' | 'UPDATE'>;
  declare pendingEmail: CreationOptional<string | null>;
  declare requestedBy: ForeignKey<User['id']>;
  declare reviewedBy: CreationOptional<ForeignKey<User['id']> | null>;
  declare requestStatus: CreationOptional<(typeof requestStatuses)[number]>;
  declare originalStateHash: CreationOptional<string | null>;
  declare firstName: string;
  declare lastName: string;
  declare email: string;
  declare profileImage: string | null;
  declare employeeId: ForeignKey<Employee['id']> | null;
  declare profileType: (typeof profileTypeOptions)[number];
  declare permissionSet: (typeof permissionSetOptions)[number] | null;
  declare status: (typeof userStatusOptions)[number];
  declare reviewerComment: CreationOptional<string | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

UserChangeRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
    actionType: { type: DataTypes.ENUM('CREATE', 'UPDATE'), allowNull: false, defaultValue: 'UPDATE' },
    pendingEmail: { type: DataTypes.STRING(100), allowNull: true, unique: true },
    requestedBy: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
    requestStatus: { type: DataTypes.ENUM(...requestStatuses), allowNull: false, defaultValue: 'PENDING_APPROVAL' },
    originalStateHash: { type: DataTypes.STRING(64), allowNull: true },
    firstName: { type: DataTypes.STRING(50), allowNull: false },
    lastName: { type: DataTypes.STRING(50), allowNull: false },
    email: { type: DataTypes.STRING(100), allowNull: false },
    profileImage: { type: DataTypes.STRING, allowNull: true },
    employeeId: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'employees', key: 'id' } },
    profileType: { type: DataTypes.ENUM(...profileTypeOptions), allowNull: false },
    permissionSet: { type: DataTypes.ENUM(...permissionSetOptions), allowNull: true },
    status: { type: DataTypes.ENUM(...userStatusOptions), allowNull: false },
    reviewerComment: { type: DataTypes.TEXT, allowNull: true },
    reviewedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize: db,
    tableName: 'user_change_requests',
    timestamps: true,
    indexes: [{ fields: ['user_id', 'request_status'] }, { fields: ['requested_by'] }, { fields: ['reviewed_by'] }],
  },
);
