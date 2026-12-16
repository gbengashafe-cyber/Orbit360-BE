import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import { Employee } from './employee.model';
import { EmployeeChangeRequest } from './employee-change-request.model';

export class EmployeeSuspension extends Model<InferAttributes<EmployeeSuspension>, InferCreationAttributes<EmployeeSuspension>> {
  declare id: CreationOptional<number>;
  declare employeeId: number;
  declare companyId: number;
  declare startDate: string;
  declare endDate: CreationOptional<string | null>;
  declare payPercentage: number;
  declare createdRequestId: number;
  declare endedRequestId: CreationOptional<number | null>;
  declare statusAppliedAt: CreationOptional<Date | null>;
  // Prevents a completed recall from reinstating the employee again after a later HR decision.
  declare status: CreationOptional<'ACTIVE' | 'CLOSED' | 'CANCELLED'>;
  declare version: CreationOptional<number>;
}

EmployeeSuspension.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employeeId: { type: DataTypes.INTEGER, allowNull: false },
    companyId: { type: DataTypes.INTEGER, allowNull: false },
    startDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: true },
    payPercentage: { type: DataTypes.INTEGER, allowNull: false },
    createdRequestId: { type: DataTypes.INTEGER, allowNull: false },
    endedRequestId: { type: DataTypes.INTEGER, allowNull: true },
    statusAppliedAt: { type: DataTypes.DATE, allowNull: true },
    status: { type: DataTypes.ENUM('ACTIVE', 'CLOSED', 'CANCELLED'), allowNull: false, defaultValue: 'ACTIVE' },
    version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  },
  { sequelize: db, tableName: 'employee_suspensions', timestamps: true, updatedAt: false },
);

export class EmployeeSuspensionRequest extends Model<
  InferAttributes<EmployeeSuspensionRequest>,
  InferCreationAttributes<EmployeeSuspensionRequest>
> {
  declare id: CreationOptional<number>;
  declare requestId: number;
  declare companyId: number;
  declare suspensionId: CreationOptional<number | null>;
  declare startDate: string;
  declare endDate: CreationOptional<string | null>;
  declare payPercentage: number;
  declare requestType: 'CREATE' | 'AMEND' | 'LIFT' | 'CANCEL';
  declare status: CreationOptional<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'STALE'>;
  declare baseVersion: CreationOptional<number | null>;
  declare paidPeriods: CreationOptional<string[] | null>;
}

EmployeeSuspensionRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    requestId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    companyId: { type: DataTypes.INTEGER, allowNull: false },
    suspensionId: { type: DataTypes.INTEGER, allowNull: true },
    startDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: true },
    payPercentage: { type: DataTypes.INTEGER, allowNull: false },
    requestType: { type: DataTypes.ENUM('CREATE', 'AMEND', 'LIFT', 'CANCEL'), allowNull: false },
    status: {
      type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'STALE'),
      allowNull: false,
      defaultValue: 'PENDING_APPROVAL',
    },
    baseVersion: { type: DataTypes.INTEGER, allowNull: true },
    paidPeriods: { type: DataTypes.JSON, allowNull: true },
  },
  { sequelize: db, tableName: 'employee_suspension_requests', timestamps: false },
);

EmployeeChangeRequest.hasOne(EmployeeSuspensionRequest, { foreignKey: 'requestId', as: 'suspensionRequest' });
EmployeeSuspensionRequest.belongsTo(EmployeeChangeRequest, { foreignKey: 'requestId', as: 'request' });
EmployeeSuspensionRequest.belongsTo(EmployeeSuspension, { foreignKey: 'suspensionId', as: 'suspension' });
Employee.hasMany(EmployeeSuspension, { foreignKey: 'employeeId', as: 'suspensions' });
EmployeeSuspension.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' });
