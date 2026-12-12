import type { Request, Response } from 'express';
import { z } from 'zod';
import { ApiResponse } from '../../utils/api-response';
import type { DepartmentChangeService } from './department-change.service';
const id = z.coerce.number().int().positive();
const reviewBody = z.object({ comment: z.string().nullable().optional() }).strict();
export class DepartmentChangeController {
  constructor(private readonly service: DepartmentChangeService) {}
  readonly create = async (req: Request, res: Response) =>
    res.status(201).json(
      ApiResponse({
        data: await this.service.submit({ makerId: id.parse(req.user?.id), input: req.body }),
        message: 'Department request submitted for approval',
      }),
    );
  readonly update = async (req: Request, res: Response) =>
    res.status(201).json(
      ApiResponse({
        data: await this.service.submit({
          departmentId: id.parse(req.params.id),
          makerId: id.parse(req.user?.id),
          input: req.body,
        }),
        message: 'Department request submitted for approval',
      }),
    );
  readonly list = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const result = await this.service.list({ page, rows });
    return res.json(
      ApiResponse({ data: result.rows, pagination: { page, rows, total: result.count, pages: Math.ceil(result.count / rows) } }),
    );
  };
  readonly approve = async (req: Request, res: Response) => this.review(req, res, 'APPROVED');
  readonly reject = async (req: Request, res: Response) => this.review(req, res, 'REJECTED');
  private readonly review = async (req: Request, res: Response, decision: 'APPROVED' | 'REJECTED') => {
    const { comment } = reviewBody.parse(req.body);
    const result = await this.service.review({
      requestId: id.parse(req.params.id),
      checkerId: id.parse(req.user?.id),
      decision,
      comment: comment ?? null,
    });
    return res.json(ApiResponse({ data: result, message: `Department request ${decision.toLowerCase()}` }));
  };
}
