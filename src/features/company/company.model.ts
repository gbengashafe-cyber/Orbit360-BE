import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { db } from '../../db';

export class Company extends Model<InferAttributes<Company>, InferCreationAttributes<Company>> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare isActive: CreationOptional<boolean>;
  declare description: CreationOptional<string | null>;
}

Company.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: 'name',
      set(value: string) {
        this.setDataValue('name', value.toUpperCase());
      },
    },
    description: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
  },
  {
    sequelize: db,
    tableName: 'companies',
    modelName: 'company',
  },
);
