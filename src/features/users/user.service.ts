import { ApiError } from '../../utils/api-error';
import { JobRole } from '../job-role/job-role.model';
import { User } from './user.model';
import type { IUserRepository } from './user.repository';
import { userIdSchema, userListQuerySchema } from './user.validator';

interface IUserListResult {
  count: number;
  rows: User[];
}

interface IJobRoleListResult {
  count: number;
  rows: JobRole[];
}

export interface IUserService {
  get(input: { page: number; rows: number; filters?: unknown }): Promise<IUserListResult>;
  getById(id: string | number): Promise<User>;
  getJobRoles(input: { page: number; rows: number }): Promise<IJobRoleListResult>;
}

export class UserService implements IUserService {
  constructor(private readonly userRepository: IUserRepository) {}

  readonly get = async ({ page, rows, filters }: { page: number; rows: number; filters?: unknown }) => {
    const query = userListQuerySchema.parse({ page, rows, filters });
    const result = await this.userRepository.read(query);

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
}
