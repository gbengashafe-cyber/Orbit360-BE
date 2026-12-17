import { CreationOptional, DataTypes, ForeignKey, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';
import { Company } from '../../features/company/company.model';
import { User } from '../../features/users/user.model';

export class HrOrganizationalScope extends Model<
  InferAttributes<HrOrganizationalScope>,
  InferCreationAttributes<HrOrganizationalScope>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<User['id']>;
  declare companyId: CreationOptional<ForeignKey<Company['id']> | null>;
  declare startsOn: string;
  declare endsOn: CreationOptional<string | null>;
  declare active: CreationOptional<boolean>;
  declare grantedBy: ForeignKey<User['id']>;
  declare revokedBy: CreationOptional<ForeignKey<User['id']> | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

HrOrganizationalScope.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    companyId: { type: DataTypes.INTEGER, allowNull: true },
    startsOn: { type: DataTypes.DATEONLY, allowNull: false },
    endsOn: { type: DataTypes.DATEONLY, allowNull: true },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    grantedBy: { type: DataTypes.INTEGER, allowNull: false },
    revokedBy: { type: DataTypes.INTEGER, allowNull: true },
    createdAt: { type: DataTypes.DATE },
    updatedAt: { type: DataTypes.DATE },
  },
  { sequelize: db, tableName: 'hr_organizational_scopes', underscored: true, timestamps: true },
);

HrOrganizationalScope.belongsTo(User, { foreignKey: 'userId', as: 'user' });
HrOrganizationalScope.belongsTo(User, { foreignKey: 'grantedBy', as: 'grantor' });
HrOrganizationalScope.belongsTo(User, { foreignKey: 'revokedBy', as: 'revoker' });
HrOrganizationalScope.belongsTo(Company, { foreignKey: 'companyId', as: 'company' });
