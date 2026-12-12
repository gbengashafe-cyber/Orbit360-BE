import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
export class CompanyChangeRequest extends Model<
  InferAttributes<CompanyChangeRequest>,
  InferCreationAttributes<CompanyChangeRequest>
> {
  declare id: CreationOptional<number>;
  declare companyId: number | null;
  declare requestedBy: number;
  declare reviewedBy: CreationOptional<number | null>;
  declare actionType: 'CREATE' | 'UPDATE';
  declare requestStatus: CreationOptional<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'>;
  declare name: string;
  declare pendingName: string | null;
  declare description: string | null;
  declare isActive: boolean;
  declare originalStateHash: string | null;
  declare reviewerComment: CreationOptional<string | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
CompanyChangeRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    companyId: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'companies', key: 'id' } },
    requestedBy: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
    actionType: { type: DataTypes.ENUM('CREATE', 'UPDATE'), allowNull: false },
    requestStatus: {
      type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      allowNull: false,
      defaultValue: 'PENDING_APPROVAL',
    },
    name: { type: DataTypes.STRING(100), allowNull: false },
    pendingName: { type: DataTypes.STRING(100), allowNull: true, unique: true },
    description: { type: DataTypes.STRING(100), allowNull: true },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false },
    originalStateHash: { type: DataTypes.STRING(64), allowNull: true },
    reviewerComment: { type: DataTypes.TEXT, allowNull: true },
    reviewedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize: db, tableName: 'company_change_requests', timestamps: true },
);
