import { Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { ApiResponse } from '../../utils/api-response';
import { JobRole } from './job-role.model';
import { JobRoleRepository } from './job-role.repository';

export class JobRoleController {
  static async getAll(req: Request, res: Response) {
    return JobRoleController.list(req, res, false);
  }

  static async getAllForManagement(req: Request, res: Response) {
    return JobRoleController.list(req, res, true);
  }

  private static async list(req: Request, res: Response, includeInactive: boolean) {
    const { page, rows } = req.pagination;
    const offset = (page - 1) * rows;

    const { count, rows: jobRoles } = await JobRole.findAndCountAll({
      where: includeInactive ? undefined : { isActive: true },
      include: [
        {
          association: 'jobRoleDepartment',
          attributes: ['id', 'name'],
          include: [{ association: 'company', attributes: ['id', 'name'] }],
        },
      ],
      limit: rows,
      offset,
      order: [['createdAt', 'DESC']],
    });

    res.json(
      ApiResponse({
        data: jobRoles,
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static async getById(req: Request, res: Response) {
    const { id } = req.params;
    const jobRole = await JobRoleRepository.readById(id);

    if (!jobRole) {
      throw ApiError.notFound('Job role not found');
    }

    res.json(ApiResponse({ data: jobRole }));
  }
}
