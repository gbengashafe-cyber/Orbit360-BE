import { JobRole } from '../job-role/job-role.model';
import { JobRolePermissions } from '../permissions/permission.model';
import { User } from './user.model';
import { UserRepository } from './user.repository';

export const userRepository = new UserRepository(User, JobRole, JobRolePermissions);
