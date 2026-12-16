import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { Department } from '../department/department.model';
import { Permission, JobRolePermissions } from '../permissions/permission.model';
import { User } from '../users/user.model';
import { JobRoleChangeController } from './job-role-change.controller';
import { JobRoleChangeRequest } from './job-role-change-request.model';
import { JobRoleChangeService } from './job-role-change.service';
import { JobRole } from './job-role.model';

const service = new JobRoleChangeService(
  db,
  JobRole,
  JobRolePermissions,
  Permission,
  Department,
  JobRoleChangeRequest,
  User,
  AuditLog,
);
export const jobRoleChangeController = new JobRoleChangeController(service);
