import { Request, Response } from 'express';
import { ApiResponse } from '../../utils/api-response';
import type { IUserService } from './user.service';

class UserController {
  constructor(private readonly userService: IUserService) {}

  readonly get = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;

    const { count, rows: users } = await this.userService.get({
      page,
      rows,
      filters: req.parsedQuery,
    });

    res.json(
      ApiResponse({
        data: users,
        message: 'User(s) fetched successfully',
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
        query: req.parsedQuery,
      }),
    );
  };

  readonly getById = async (req: Request, res: Response) => {
    const { id } = req.params;
    const user = await this.userService.getById(id);

    res.json(
      ApiResponse({
        data: user,
        message: 'User fetched successfully',
      }),
    );
  };

  readonly getJobRoles = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const user = await this.userService.getJobRoles({ page, rows });

    res.json(
      ApiResponse({
        data: user,
        message: 'User fetched successfully',
      }),
    );
  };
}

export { UserController };
