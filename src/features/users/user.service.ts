import { InferAttributes, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { AuthUtil } from '../authentication/auth.utils';
import { JobRole } from '../job-role/job-role.model';
import { User } from './user.model';
import type { IUserRepository } from './user.repository';
import { createUserSchema, updateUserSchema, userIdSchema, userListQuerySchema, wrappedUserSchema } from './user.validator';

export interface TransactionManager {
  transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T>;
}

export interface IUserListResult {
  count: number;
  rows: User[];
}

export interface IJobRoleListResult {
  count: number;
  rows: JobRole[];
}

export interface IUserService {
  create(payload: unknown): Promise<{ id: number }>;
  get(input: { page: number; rows: number; filters?: unknown }): Promise<IUserListResult>;
  getById(id: string | number): Promise<User>;
  getJobRoles(input: { page: number; rows: number }): Promise<IJobRoleListResult>;
  update(id: string | number, payload: unknown): Promise<User>;
}

export class UserService implements IUserService {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly transactionManager: TransactionManager,
  ) {}

  readonly create = async (payload: unknown) => {
    const user = createUserSchema.parse(payload);
    const { password, ...userDetails } = user;
    const rawPassword = password || AuthUtil.generatePassword();

    if (password && !AuthUtil.validate(password).strong) {
      throw ApiError.badRequest('Password is not strong enough');
    }

    const hashedPassword = await AuthUtil.hashPassword(rawPassword);
    const createdUser = await this.transactionManager.transaction((transaction) =>
      this.userRepository.create({ ...userDetails, password: hashedPassword }, transaction),
    );

    return { id: createdUser.id };
  };

  readonly get = async ({ page, rows, filters }: { page: number; rows: number; filters?: unknown }) => {
    const query = userListQuerySchema.parse({ page, rows, filters });
    const result = await this.userRepository.read(query);

    if (result.rows.length === 0) {
      throw ApiError.notFound('No user found');
    }

    return result;
  };

  readonly getById = async (id: string | number) => {
    const userId = userIdSchema.parse(id);
    const user = await this.userRepository.readById(userId);

    if (!user) {
      throw ApiError.notFound('User not found');
    }

    return user;
  };

  readonly getJobRoles = async ({ page, rows }: { page: number; rows: number }) => {
    const query = userListQuerySchema.parse({ page, rows });
    return this.userRepository.readJobRoles(query);
  };

  readonly update = async (id: string | number, payload: unknown) => {
    const userId = userIdSchema.parse(id);
    const wrappedPayload = wrappedUserSchema.safeParse(payload);
    const userPayload = wrappedPayload.success ? wrappedPayload.data.user : payload;
    const user = updateUserSchema.parse(userPayload);
    const existingUser = await this.userRepository.readById(userId);

    if (!existingUser) {
      throw ApiError.notFound('User not found');
    }

    const { password, ...userDetails } = user;
    const updates: Partial<InferAttributes<User>> = { ...userDetails };

    if (password) {
      if (!AuthUtil.validate(password).strong) {
        throw ApiError.badRequest('Password is not strong enough');
      }

      updates.password = await AuthUtil.hashPassword(password);
    }

    if (Object.keys(updates).length === 0) {
      throw ApiError.badRequest('At least one user field must be provided');
    }

    await this.transactionManager.transaction((transaction) => this.userRepository.update(userId, updates, { transaction }));

    const updatedUser = await this.userRepository.readById(userId);
    if (!updatedUser) {
      throw ApiError.notFound('User not found');
    }

    return updatedUser;
  };
}
