import { z } from 'zod';
import type { AuditLeaveRepository } from './audit-leave.repository';

const listQuerySchema = z.object({ page: z.number().int().positive(), rows: z.number().int().positive().max(250) });

export class AuditLeaveService {
  constructor(private readonly repository: AuditLeaveRepository) {}

  readonly list = ({ page, rows }: { page: number; rows: number }) => this.repository.list(listQuerySchema.parse({ page, rows }));
}
