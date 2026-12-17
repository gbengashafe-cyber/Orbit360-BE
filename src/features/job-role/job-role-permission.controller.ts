import type { Request, Response } from 'express';
import { apiResponse } from '../../utils/api-response';
import type { JobRolePermissionService } from './job-role-permission.service';

export class JobRolePermissionController {
  constructor(private readonly service: JobRolePermissionService) {}

  readonly list = async (_req: Request, res: Response) => {
    const permissions = await this.service.list();
    return res.json(apiResponse({ data: permissions, message: 'Permission catalog fetched successfully' }));
  };
}
