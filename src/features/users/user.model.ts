import { CreationOptional, DataTypes, ForeignKey, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import type { Employee } from '../employee/employee.model';

export const userStatusOptions = ['ACTIVE', 'INACTIVE', 'LOCKED', 'PENDING_APPROVAL'] as const;
export const profileTypeOptions = ['ADMIN', 'EMPLOYEE'] as const;
export const permissionSetOptions = ['USER_ADMIN', 'AUDIT'] as const;

// Employee job-role permissions apply independently of the account's elevated permission set.

export class User extends Model<InferAttributes<User>, InferCreationAttributes<User>> {
  declare id: CreationOptional<number>;
  declare firstName: string;
  declare lastName: string;
  declare email: string;
  declare password: string | null;
  declare profileImage: CreationOptional<string | null>;
  declare googleId: CreationOptional<string | null>;
  declare profileType: CreationOptional<(typeof profileTypeOptions)[number]>;
  declare permissionSet: CreationOptional<(typeof permissionSetOptions)[number] | null>;
  declare employeeId: CreationOptional<ForeignKey<Employee['id']> | null>;
  declare status: CreationOptional<(typeof userStatusOptions)[number]>;
  // Incremented when approved access changes invalidate existing access and refresh tokens.
  declare accessVersion: CreationOptional<number>;
  declare failedLoginAttempts: CreationOptional<number>;
  declare lastLoginDate: CreationOptional<Date>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date | null>;
}

User.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    email: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: 'email',
    },
    password: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    firstName: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    lastName: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    profileImage: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    googleId: {
      type: DataTypes.STRING,
      allowNull: true,
      unique: 'googleId',
    },
    profileType: {
      type: DataTypes.ENUM,
      values: profileTypeOptions,
      allowNull: false,
      defaultValue: 'EMPLOYEE',
    },
    permissionSet: {
      type: DataTypes.ENUM(...permissionSetOptions),
      allowNull: true,
      defaultValue: null,
    },
    employeeId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: 'employees', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    },
    status: {
      type: DataTypes.ENUM(...userStatusOptions),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    accessVersion: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    failedLoginAttempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    lastLoginDate: {
      type: DataTypes.DATE,
    },
    createdAt: { type: DataTypes.DATE },
    updatedAt: { type: DataTypes.DATE },
  },
  {
    sequelize: db,
    tableName: 'users',
    timestamps: true,
    paranoid: true,
    indexes: [{ unique: true, fields: ['employee_id'] }],
  },
);
