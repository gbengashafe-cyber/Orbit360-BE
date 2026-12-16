import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import { User } from '../users/user.model';
import { Loan } from './loan.model';

export class LoanEventRequest extends Model<InferAttributes<LoanEventRequest>, InferCreationAttributes<LoanEventRequest>> {
  declare id: CreationOptional<number>;
  declare loanId: number;
  declare eventType: 'DISBURSEMENT' | 'PAYOFF';
  declare effectiveDate: string;
  declare status: CreationOptional<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'>;
  declare requestedBy: number;
  declare reviewedBy: CreationOptional<number | null>;
  declare reviewerComment: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
}

LoanEventRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    loanId: { type: DataTypes.INTEGER, allowNull: false },
    eventType: { type: DataTypes.ENUM('DISBURSEMENT', 'PAYOFF'), allowNull: false },
    effectiveDate: { type: DataTypes.DATEONLY, allowNull: false },
    status: {
      type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      defaultValue: 'PENDING_APPROVAL',
      allowNull: false,
    },
    requestedBy: { type: DataTypes.INTEGER, allowNull: false },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true },
    reviewerComment: { type: DataTypes.STRING(300), allowNull: true },
    createdAt: { type: DataTypes.DATE, allowNull: false },
  },
  { sequelize: db, tableName: 'loan_event_requests', timestamps: true, updatedAt: false },
);

Loan.hasMany(LoanEventRequest, { foreignKey: 'loanId', as: 'eventRequests' });
LoanEventRequest.belongsTo(Loan, { foreignKey: 'loanId', as: 'loan' });
LoanEventRequest.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
