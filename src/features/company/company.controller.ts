import { Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { ApiResponse } from '../../utils/api-response';
import { CompanyRepository } from './company.repository';

class CompanyController {
  static async get(req: Request, res: Response) {
    return CompanyController.list(req, res, false);
  }

  static async getAllForManagement(req: Request, res: Response) {
    return CompanyController.list(req, res, true);
  }

  private static async list(req: Request, res: Response, includeInactive: boolean) {
    const { page, rows } = req.pagination;

    const { count, rows: companies } = await CompanyRepository.read({
      page,
      rows,
      includeInactive,
    });

    res.json(
      ApiResponse({
        data: companies,
        message: 'Companies fetched successfully',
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
    const company = await CompanyRepository.readById(id);

    if (!company) {
      throw ApiError.notFound('Company not found');
    }

    res.json(
      ApiResponse({
        data: company,
        message: 'Company fetched successfully',
      }),
    );
  }

  static async getDepartments(req: Request, res: Response) {
    const companyId = req.params?.companyId as unknown as number;

    const company = await CompanyRepository.readDepartments(companyId);

    if (!company) {
      throw ApiError.notFound('Company not found');
    }

    res.json(
      ApiResponse({
        data: company,
        message: 'Company fetched successfully',
      }),
    );
  }
}

export { CompanyController };
