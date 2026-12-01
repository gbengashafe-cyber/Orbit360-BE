import { CreationOptional, DataTypes, ForeignKey, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import type { Employee } from '../employee/employee.model';

export const userStatusOptions = ['ACTIVE', 'INACTIVE', 'LOCKED', 'PENDING_APPROVAL'] as const;
export const profileTypeOptions = ['ADMIN', 'EMPLOYEE'] as const;
export const permissionSetOptions = ['USER_ADMIN', 'AUDIT'] as const;

/* 
profileType (Built-in, System-level):

Values: ADMIN or EMPLOYEE
Purpose: Core system access level
admin = full platform access, can manage users, and modify permissions
employee = standard employee access, restricted to self-service features

*/

export class User extends Model<InferAttributes<User>, InferCreationAttributes<User>> {
  declare id: CreationOptional<number>;
  declare firstName: string;
  declare lastName: string;
  declare email: string;
  declare password: string;
  declare profileImage: CreationOptional<string | null>;
  declare googleId: CreationOptional<string | null>;
  declare profileType: CreationOptional<(typeof profileTypeOptions)[number]>;
  declare permissionSet: CreationOptional<(typeof permissionSetOptions)[number] | null>;
  declare employeeId: CreationOptional<ForeignKey<Employee['id']> | null>;
  declare status: CreationOptional<(typeof userStatusOptions)[number]>;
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
      allowNull: false,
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
      defaultValue: 'active',
    },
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
