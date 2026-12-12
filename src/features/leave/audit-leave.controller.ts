import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/api-response';
import type { AuditLeaveService } from './audit-leave.service';

export class AuditLeaveController {
  constructor(private readonly service: AuditLeaveService) {}

  readonly list = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const result = await this.service.list({ page, rows });
    return res.json(
      ApiResponse({
        data: result.rows,
        message: 'Restricted leave requests fetched successfully',
        pagination: { total: result.count, page, rows, pages: Math.ceil(result.count / rows) },
      }),
    );
  };
}
