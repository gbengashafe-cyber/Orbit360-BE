import { Op, Transaction } from 'sequelize';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { Company } from '../../features/company/company.model';
import { User } from '../../features/users/user.model';
import { HrOrganizationalScope } from './hr-organizational-scope.model';

export interface HrScopeCoverage {
  groupWide: boolean;
  companyIds: number[];
}

export const lagosToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );

const effectiveWhere = (today: string) => ({
  active: true,
  startsOn: { [Op.lte]: today },
  [Op.or]: [{ endsOn: null }, { endsOn: { [Op.gte]: today } }],
});

export class HrOrganizationalScopeService {
  static async resolve(userId: number, transaction?: Transaction): Promise<HrScopeCoverage | null> {
    const rows = await HrOrganizationalScope.findAll({
      where: { userId, ...effectiveWhere(lagosToday()) },
      attributes: ['companyId'],
      transaction,
    });
    if (!rows.length) {
      return null;
    }
    return {
      groupWide: rows.some((row) => row.companyId == null),
      companyIds: [...new Set(rows.map((row) => Number(row.companyId)).filter(Boolean))],
    };
  }

  static async require(userId: number, transaction?: Transaction): Promise<HrScopeCoverage> {
    const scope = await this.resolve(userId, transaction);
    if (!scope) {
      throw ApiError.forbidden('No active HR organizational assignment');
    }
    return scope;
  }

  static covers(scope: HrScopeCoverage, companyId: number) {
    return scope.groupWide || scope.companyIds.includes(companyId);
  }

  static async list() {
    return HrOrganizationalScope.findAll({
      include: [
        { model: User, as: 'user', attributes: ['id', 'firstName', 'lastName', 'email', 'status'] },
        { model: Company, as: 'company', attributes: ['id', 'name'] },
      ],
      order: [
        ['active', 'DESC'],
        ['userId', 'ASC'],
        ['companyId', 'ASC'],
      ],
    });
  }

  static async grant(input: {
    userId: number;
    companyId?: number | null;
    startsOn: string;
    endsOn?: string | null;
    grantedBy: number;
  }) {
    return db.transaction(async (transaction) => {
      const [user, company] = await Promise.all([
        User.findByPk(input.userId, { attributes: ['id'], transaction, lock: transaction.LOCK.SHARE }),
        input.companyId == null
          ? Promise.resolve(null)
          : Company.findByPk(input.companyId, { attributes: ['id'], transaction, lock: transaction.LOCK.SHARE }),
      ]);
      if (!user) {
        throw ApiError.notFound('User not found');
      }
      if (input.companyId != null && !company) {
        throw ApiError.notFound('SBU not found');
      }

      const requestedEnd = input.endsOn ?? '9999-12-31';
      const overlapping = await HrOrganizationalScope.findOne({
        where: {
          userId: input.userId,
          active: true,
          startsOn: { [Op.lte]: requestedEnd },
          [Op.and]: [
            { [Op.or]: [{ endsOn: null }, { endsOn: { [Op.gte]: input.startsOn } }] },
            input.companyId == null ? {} : { [Op.or]: [{ companyId: null }, { companyId: input.companyId }] },
          ],
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (overlapping) {
        throw ApiError.badRequest('Overlapping HR organizational assignment');
      }

      if (input.companyId == null) {
        const anyOverlapping = await HrOrganizationalScope.findOne({
          where: {
            userId: input.userId,
            active: true,
            startsOn: { [Op.lte]: requestedEnd },
            [Op.or]: [{ endsOn: null }, { endsOn: { [Op.gte]: input.startsOn } }],
          },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (anyOverlapping) {
          throw ApiError.badRequest('A group-wide assignment overlaps an existing SBU assignment');
        }
      }

      return HrOrganizationalScope.create(
        {
          userId: input.userId,
          companyId: input.companyId ?? null,
          startsOn: input.startsOn,
          endsOn: input.endsOn ?? null,
          grantedBy: input.grantedBy,
        },
        { transaction },
      );
    });
  }

  static async revoke(id: number, revokedBy: number) {
    const [updated] = await HrOrganizationalScope.update({ active: false, revokedBy }, { where: { id, active: true } });
    if (!updated) {
      throw ApiError.notFound('Active HR organizational assignment not found');
    }
  }
}
