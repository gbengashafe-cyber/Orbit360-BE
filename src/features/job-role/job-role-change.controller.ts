import type { Request, Response } from 'express';
import { z } from 'zod';
import { ApiResponse } from '../../utils/api-response';
import type { JobRoleChangeService } from './job-role-change.service';

const idSchema = z.coerce.number().int().positive();
const reviewSchema = z.object({ comment: z.string().nullable().optional() }).strict();

export class JobRoleChangeController {
  constructor(private readonly service: JobRoleChangeService) {}

  readonly create = async (req: Request, res: Response) => {
    const result = await this.service.submit({ makerId: idSchema.parse(req.user?.id), input: req.body });
    return res.status(201).json(ApiResponse({ data: result, message: 'Job role request submitted for approval' }));
  };

  readonly update = async (req: Request, res: Response) => {
    const result = await this.service.submit({
      roleId: idSchema.parse(req.params.id),
      makerId: idSchema.parse(req.user?.id),
      input: req.body,
    });
    return res.status(201).json(ApiResponse({ data: result, message: 'Job role change submitted for approval' }));
  };

  readonly list = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const result = await this.service.list({ page, rows });
    return res.json(
      ApiResponse({ data: result.rows, pagination: { total: result.count, page, rows, pages: Math.ceil(result.count / rows) } }),
    );
  };

  readonly approve = async (req: Request, res: Response) => this.review(req, res, 'APPROVED');
  readonly reject = async (req: Request, res: Response) => this.review(req, res, 'REJECTED');

  private readonly review = async (req: Request, res: Response, decision: 'APPROVED' | 'REJECTED') => {
    const { comment } = reviewSchema.parse(req.body);
    const result = await this.service.review({
      requestId: idSchema.parse(req.params.id),
      checkerId: idSchema.parse(req.user?.id),
      decision,
      comment: comment ?? null,
    });
    return res.json(ApiResponse({ data: result, message: `Job role request ${decision.toLowerCase()}` }));
  };
}
