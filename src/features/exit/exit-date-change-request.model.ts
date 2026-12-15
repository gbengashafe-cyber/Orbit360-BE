import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';

export class ExitDateChangeRequest extends Model<
  InferAttributes<ExitDateChangeRequest>,
  InferCreationAttributes<ExitDateChangeRequest>
> {
  declare id: CreationOptional<number>;
  declare exitId: string;
  declare lastWorkingDate: string;
  declare originalLastWorkingDate: string;
  declare requestedBy: number;
  declare reviewedBy: CreationOptional<number | null>;
  declare requestStatus: CreationOptional<'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'>;
  declare reviewerComment: CreationOptional<string | null>;
  declare reviewedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ExitDateChangeRequest.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    exitId: { type: DataTypes.UUID, allowNull: false },
    lastWorkingDate: { type: DataTypes.DATEONLY, allowNull: false },
    originalLastWorkingDate: { type: DataTypes.DATEONLY, allowNull: false },
    requestedBy: { type: DataTypes.INTEGER, allowNull: false },
    reviewedBy: { type: DataTypes.INTEGER, allowNull: true },
    requestStatus: {
      type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      allowNull: false,
      defaultValue: 'PENDING_APPROVAL',
    },
    reviewerComment: { type: DataTypes.TEXT, allowNull: true },
    reviewedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize: db, tableName: 'exit_date_change_requests', timestamps: true },
);
