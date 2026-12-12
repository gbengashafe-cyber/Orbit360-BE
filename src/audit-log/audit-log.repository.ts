import type { ModelStatic } from 'sequelize';
import type { AuditLog } from './audit-log.model';

export class AuditLogRepository {
  constructor(private readonly auditLog: ModelStatic<AuditLog>) {}

  readonly getMetadata = ({ page, rows }: { page: number; rows: number }) =>
    this.auditLog.findAndCountAll({
      attributes: ['id', 'userId', 'action', 'entity', 'entityId', 'createdAt'],
      limit: rows,
      offset: (page - 1) * rows,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });
}
