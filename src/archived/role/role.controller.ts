import { Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { RoleRepository } from './role.repository';

class RoleController {
  static readonly create = async (req: Request, res: Response) => {
    const result = await RoleRepository.create(req.body.role);
    return res.send(apiResponse({ message: 'Role created successfully', data: { id: result.id } }));
  };

  static async get(req: Request, res: Response) {
    const { page, rows } = req.pagination!;
    const query = req.parsedQuery;

    const { count, rows: roles } = await RoleRepository.read({
      page,
      rows,
      query,
    });

    if (!roles.length) {
      throw ApiError.notFound('No role found');
    }

    res.json(
      apiResponse({
        data: roles,
        message: 'Role(s) fetched successfully',
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
        query,
      }),
    );
  }

  static readonly getById = async (req: Request, res: Response) => {
    const { id } = req.params;
    const role = await RoleRepository.readById(id);

    if (!role) {
      throw ApiError.notFound('Role not found');
    }

    res.json(
      apiResponse({
        data: role,
        message: 'Role fetched successfully',
      }),
    );
  };

  static readonly update = async (req: Request, res: Response) => {
    const { id } = req.params;

    await RoleRepository.update(id, req.body.role);

    res.json(
      apiResponse({
        data: { ...req.body.role, id },
        message: 'Role updated successfully',
      }),
    );
  };
}

export { RoleController };
