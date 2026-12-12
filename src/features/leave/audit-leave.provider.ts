import { Employee } from '../employee/employee.model';
import { AuditLeaveController } from './audit-leave.controller';
import { AuditLeaveRepository } from './audit-leave.repository';
import { AuditLeaveService } from './audit-leave.service';
import { Leave } from './leave.model';

const repository = new AuditLeaveRepository(Leave, Employee);
const service = new AuditLeaveService(repository);
export const auditLeaveController = new AuditLeaveController(service);
