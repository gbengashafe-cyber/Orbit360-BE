import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/api-response';
import type { UserChangeRequestService } from './user-change-request.service';
import { userChangeReviewBodySchema } from './user.validator';

export class UserChangeRequestController {
  constructor(private readonly userChangeService: UserChangeRequestService) {}

  readonly submitCreation = async (req: Request, res: Response) => {
    const result = await this.userChangeService.submitCreation({ makerId: req.user?.id, input: req.body });
    return res.status(201).json(ApiResponse({ data: result, message: 'Account creation submitted for approval' }));
  };

  readonly submit = async (req: Request, res: Response) => {
    const result = await this.userChangeService.submit({ userId: req.params.id, makerId: req.user?.id, changes: req.body });
    return res.status(201).json(ApiResponse({ data: result, message: 'User change request submitted for approval' }));
  };

  readonly list = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const result = await this.userChangeService.list({ page, rows });
    return res.json(
      ApiResponse({
        data: result.rows,
        message: 'User change requests fetched successfully',
        pagination: { total: result.count, page, rows, pages: Math.ceil(result.count / rows) },
      }),
    );
  };

  readonly getById = async (req: Request, res: Response) => {
    const result = await this.userChangeService.getById(req.params.id);
    return res.json(ApiResponse({ data: result, message: 'User change request fetched successfully' }));
  };

  readonly approve = async (req: Request, res: Response) => {
    const { comment } = userChangeReviewBodySchema.parse(req.body);
    const result = await this.userChangeService.approve({ requestId: req.params.id, checkerId: req.user?.id, comment });
    return res.json(ApiResponse({ data: result, message: 'User change request approved' }));
  };

  readonly reject = async (req: Request, res: Response) => {
    const { comment } = userChangeReviewBodySchema.parse(req.body);
    const result = await this.userChangeService.reject({ requestId: req.params.id, checkerId: req.user?.id, comment });
    return res.json(ApiResponse({ data: result, message: 'User change request rejected' }));
  };
}
