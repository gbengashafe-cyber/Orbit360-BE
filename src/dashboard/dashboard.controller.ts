import { Request, Response } from 'express';
import z from 'zod';
import { requireUser } from '../features/authentication/authenticated-user';
import { apiResponse } from '../utils/api-response';
import { DashboardService } from './dashboard.service';
import { lagosToday } from './hr-dashboard/hr-organizational-scope.service';
import { getPersonalDashboard } from './personal-dashboard.service';

const startOfSixMonthWindow = (today: string) => {
  const [year, month] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10);
};

const querySchema = z
  .strictObject({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    companyId: z.coerce.number().int().positive().optional(),
    departmentId: z.coerce.number().int().positive().optional(),
  })
  .transform((input) => {
    const today = lagosToday();
    return { ...input, from: input.from ?? startOfSixMonthWindow(today), to: input.to ?? today };
  })
  .refine(({ from, to }) => from <= to, { message: 'From date cannot be after to date', path: ['to'] })
  .refine(({ from, to }) => (Date.parse(to) - Date.parse(from)) / 86_400_000 <= 366, {
    message: 'Reporting period cannot exceed 366 days',
    path: ['to'],
  });

export class DashboardController {
  static readonly getPersonal = async (req: Request, res: Response) => {
    const data = await getPersonalDashboard(requireUser(req).email);
    return res.json(apiResponse({ data }));
  };

  static readonly getStats = async (req: Request, res: Response) => {
    const filters = querySchema.parse(req.query ?? {});
    const data = await DashboardService.getDashboard({ user: requireUser(req), filters });
    return res.json(apiResponse({ data }));
  };
}
