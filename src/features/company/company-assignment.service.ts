import type { ModelStatic, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import type { Company } from './company.model';
export class CompanyAssignmentService {
  constructor(private readonly companies: ModelStatic<Company>) {}
  readonly assertAssignable = async ({ companyId, transaction }: { companyId: number; transaction: Transaction }) => {
    const company = await this.companies.findByPk(companyId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!company || !company.isActive) {
      throw ApiError.badRequest('Choose an active company');
    }
  };
}
