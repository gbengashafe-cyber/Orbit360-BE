import { Request, Response } from 'express';
import { ApiResponse } from '../utils/api-response';
import { AuditLogRepository } from './audit-log.repository';

export class AuditLogController {
  constructor(private readonly auditLogRepository: AuditLogRepository) {}

  readonly getMetadata = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const result = await this.auditLogRepository.getMetadata({ page, rows });
    return res.json(
      ApiResponse({
        data: result.rows,
        message: 'Audit events fetched successfully',
        pagination: { total: result.count, page, rows, pages: Math.ceil(result.count / rows) },
      }),
    );
  };
}
