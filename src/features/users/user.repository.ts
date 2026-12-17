import { CreationAttributes, InferAttributes, ModelStatic, Op, Transaction } from 'sequelize';
import { JobRole } from '../job-role/job-role.model';
import { JobRolePermissions } from '../permissions/permission.model';
import { User } from './user.model';

interface UserListQuery {
  page: number;
  rows: number;
  filters?: { search?: string };
}

export interface IUserRepository {
  create(user: CreationAttributes<User>, transaction: Transaction): Promise<User>;
  read(query: UserListQuery): Promise<{ rows: User[]; count: number }>;
  readById(id: string | number): Promise<User | null>;
  readJobRoles(query: UserListQuery): Promise<{ rows: JobRole[]; count: number }>;
  update(
    id: string | number,
    user: Partial<InferAttributes<User>>,
    options: { transaction: Transaction },
  ): Promise<[affectedCount: number]>;
}

export class UserRepository implements IUserRepository {
  constructor(
    private readonly userModel: ModelStatic<User>,
    private readonly jobRoleModel: ModelStatic<JobRole>,
    private readonly jobRolePermissionModel: ModelStatic<JobRolePermissions>,
  ) {}

  readonly create = (user: CreationAttributes<User>, transaction: Transaction) => {
    return this.userModel.create(user, {
      transaction,
      fields: ['firstName', 'lastName', 'email', 'password', 'employeeId', 'profileType', 'permissionSet'],
    });
  };

  readonly read = async ({ page, rows, filters }: UserListQuery) => {
    const whereCondition: any = {};

    if (filters?.search) {
      whereCondition[Op.or] = [
        { firstName: { [Op.like]: `%${filters.search}%` } },
        { lastName: { [Op.like]: `%${filters.search}%` } },
        { email: { [Op.like]: `%${filters.search}%` } },
      ];
    }
    return this.userModel.findAndCountAll({
      attributes: { exclude: ['password', 'createdAt', 'updatedAt'] },
      where: whereCondition,
      limit: rows,
      offset: (page - 1) * rows,
      order: [['id', 'ASC']],
    });
  };

  readonly readJobRoles = async ({ page, rows }: UserListQuery) => {
    return this.jobRoleModel.findAndCountAll({
      include: [
        {
          model: this.jobRolePermissionModel,
          as: 'permissions',
          include: [{ association: 'permissionDetails', attributes: ['code', 'description'] }],
        },
      ],
      limit: rows,
      offset: (page - 1) * rows,
    });
  };

  readonly readById = (id: string | number) => {
    return this.userModel.findByPk(id, {
      raw: true,
      attributes: { exclude: ['password', 'createdAt', 'updatedAt', 'deletedAt'] },
    });
  };

  readonly readByEmployeeId = (employeeId: number, transaction?: Transaction) => {
    return this.userModel.findOne({
      where: { employeeId },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
    });
  };

  readonly updateEmployeeAccount = (user: User, values: Partial<InferAttributes<User>>, transaction: Transaction) =>
    user.update({ ...user, ...values }, { transaction });

  readonly update = async (
    id: string | number,
    user: Partial<InferAttributes<User>>,
    { transaction }: { transaction: Transaction },
  ) => this.userModel.update(user, { where: { id }, transaction });
}
