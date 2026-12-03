import { JobRole } from './job-role.model';
import { JobRoleAssignmentService } from './job-role-assignment.service';

export const jobRoleAssignmentService = new JobRoleAssignmentService(JobRole);
