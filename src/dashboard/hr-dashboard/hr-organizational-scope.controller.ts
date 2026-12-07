import { Request, Response } from 'express';
import z from 'zod';
import { ApiResponse } from '../../utils/api-response';
import { HrOrganizationalScopeService } from './hr-organizational-scope.service';

const isoDate = z.iso.date();
const grantSchema = z
  .strictObject({
    userId: z.coerce.number().int().positive(),
    companyId: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
    startsOn: isoDate,
    endsOn: z.union([isoDate, z.null()]).optional(),
  })
  .refine(({ startsOn, endsOn }) => !endsOn || endsOn >= startsOn, {
    message: 'End date cannot be before start date',
    path: ['endsOn'],
  });

const idSchema = z.coerce.number().int().positive();

export class HrOrganizationalScopeController {
  static async list(_req: Request, res: Response) {
    return res.json(ApiResponse({ data: await HrOrganizationalScopeService.list() }));
  }

  static async grant(req: Request, res: Response) {
    const input = grantSchema.parse(req.body);
    const data = await HrOrganizationalScopeService.grant({ ...input, grantedBy: req.user!.id });
    return res.status(201).json(ApiResponse({ data, message: 'HR organizational assignment granted' }));
  }

  static async revoke(req: Request, res: Response) {
    await HrOrganizationalScopeService.revoke(idSchema.parse(req.params.id), req.user!.id);
    return res.json(ApiResponse({ data: {}, message: 'HR organizational assignment revoked' }));
  }
}
