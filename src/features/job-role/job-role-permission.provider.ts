import { Permission } from '../permissions/permission.model';
import { JobRolePermissionController } from './job-role-permission.controller';
import { JobRolePermissionService } from './job-role-permission.service';

const service = new JobRolePermissionService(Permission);
export const jobRolePermissionController = new JobRolePermissionController(service);
