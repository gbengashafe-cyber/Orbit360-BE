import { db } from '../../db';
import { AuditLog } from '../../audit-log/audit-log.model';
import { Company } from '../company/company.model';
import { Employee } from '../employee/employee.model';
import { JobRole } from '../job-role/job-role.model';
import { User } from '../users/user.model';
import { Department } from './department.model';
import { DepartmentChangeRequest } from './department-change-request.model';
import { DepartmentChangeRepository } from './department-change.repository';
import { DepartmentChangeService } from './department-change.service';
import { DepartmentChangeController } from './department-change.controller';
const repository = new DepartmentChangeRepository(
  Department,
  Company,
  Employee,
  JobRole,
  DepartmentChangeRequest,
  User,
  AuditLog,
);
const service = new DepartmentChangeService(repository, db);
export const departmentChangeController = new DepartmentChangeController(service);
