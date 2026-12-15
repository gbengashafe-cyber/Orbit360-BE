import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import { User } from '../users/user.model';
import { PayrollBatch } from './payroll-batch.model';

export class PayrollOverride extends Model<InferAttributes<PayrollOverride>, InferCreationAttributes<PayrollOverride>> {
  declare id: CreationOptional<number>;
  declare batchId: number;
  declare requestedBy: number;
  declare reviewedBy: CreationOptional<number | null>;
  declare status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  declare approverNote: CreationOptional<string | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
}

PayrollOverride.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    batchId: { type: DataTypes.INTEGER, allowNull: false },
    requestedBy: { type: DataTypes.INTEGER, allowNull: false },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true },
    status: { type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'), allowNull: false },
    approverNote: { type: DataTypes.STRING(1000), allowNull: true },
    reviewedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
  },
  { sequelize: db, tableName: 'payroll_override_requests', timestamps: true, updatedAt: false },
);

PayrollOverride.belongsTo(PayrollBatch, { as: 'batch', foreignKey: 'batchId' });
PayrollOverride.belongsTo(User, { as: 'initiator', foreignKey: 'requestedBy' });
