import { AuditLogController } from './audit-log.controller';
import { AuditLog } from './audit-log.model';
import { AuditLogRepository } from './audit-log.repository';

export const auditLogController = new AuditLogController(new AuditLogRepository(AuditLog));
