import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { ApiResponse } from '../../utils/api-response';
import { logger } from '../../utils/logger';
import { Department } from './department.model';
import { DepartmentRepository } from './department.repository';

export class DepartmentController {
  static async getAll(req: Request, res: Response, next: NextFunction) {
    return DepartmentController.list(req, res, next, false);
  }

  static async getAllForManagement(req: Request, res: Response, next: NextFunction) {
    return DepartmentController.list(req, res, next, true);
  }

  private static async list(req: Request, res: Response, next: NextFunction, includeInactive: boolean) {
    try {
      const { page, rows } = req.pagination!;
      const offset = (page - 1) * rows;

      const { count, rows: departments } = await Department.findAndCountAll({
        where: includeInactive ? undefined : { isActive: true },
        limit: rows,
        offset,
        order: [['createdAt', 'DESC']],
        include: [{ association: 'company', attributes: ['id', 'name', 'description'] }],
      });

      res.json(
        ApiResponse({
          data: departments,
          message: '',
          pagination: {
            total: count,
            page,
            rows,
            pages: Math.ceil(count / rows),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching departments: ${error}`);
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const department = await Department.findByPk(id, {
        include: [{ association: 'company', attributes: ['id', 'name', 'description'] }],
      });

      if (!department) {
        throw ApiError.notFound('Department not found');
      }

      res.json(ApiResponse({ data: department, message: '' }));
    } catch (error) {
      logger.error(`Error fetching department: ${error}`);
      next(error);
    }
  }

  static readonly getDepartmentEmployees = async (req: Request, res: Response) => {
    const { id } = req.params;
    const { rows, page } = req.pagination;

    const departmentEmployees = await DepartmentRepository.getEmployees(id, { page, rows, filters: req.parsedQuery });

    const responsePayload = departmentEmployees ? departmentEmployees : { employees: [] };

    res.json(ApiResponse({ data: responsePayload, message: '' }));
  };

  static readonly getDepartmentJobRoles = async (req: Request, res: Response) => {
    const { id } = req.params;
    const { rows, page } = req.pagination;

    const departmentJobRoles = await DepartmentRepository.getJobRoles(id, { page, rows, filters: req.parsedQuery });

    res.json(ApiResponse({ data: departmentJobRoles || [], message: '' }));
  };
}
