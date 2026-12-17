import { Op, Transaction } from 'sequelize';
import { ApiError } from '../../utils/api-error';
import { Payroll } from './payroll.model';
import { PayrollBatch } from './payroll-batch.model';
import { Company } from '../company/company.model';
import { db } from '../../db';

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const currentOrPendingBatch = {
  model: PayrollBatch,
  attributes: [],
  required: true,
  where: PayrollBatch.currentOrPendingScope(),
};
export const isPayPeriod = (value: string) => PERIOD.test(value);

/**
 * Shared payroll serialization point (D22, D25, D26). Payroll generation locks its SBU row at the start of its
 * transaction; an SBU transfer (Staff Movement completion or an Employee Management SBU change) locks the origin and
 * destination SBU rows, in ascending id order, before locking the employee. Generation and transfers touching the same
 * SBU therefore run one after the other, so a transfer either sees the period already paid (and is refused) or commits
 * before generation selects employees (so the origin excludes and the destination includes the employee).
 * Lock order everywhere: Staff Movement request rows → SBU rows → employee row.
 */
export async function lockPayrollCompanies(companyIds: number[], transaction: Transaction) {
  const ids = [...new Set(companyIds.filter(Boolean))].sort((a, b) => a - b);
  if (!ids.length) {
    return;
  }
  await Company.findAll({
    where: { id: { [Op.in]: ids } },
    attributes: ['id'],
    order: [['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

/** Current monthly pay period in Africa/Lagos (YYYY-MM). */
export const currentPayPeriod = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .slice(0, 7);

export function shiftPeriod(period: string, months: number) {
  const [year, month] = period.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The first period an SBU change can take effect for an employee: after their latest payroll row, else the current period. */
export async function nextUnpaidPeriod(employeeId: number, transaction: Transaction) {
  const latest = await Payroll.findOne({
    where: { employeeId },
    include: [currentOrPendingBatch],
    attributes: [[db.col('PayrollBatch.pay_period'), 'payPeriod']],
    order: [[PayrollBatch, 'payPeriod', 'DESC']],
    transaction,
    lock: transaction.LOCK.SHARE,
  });
  const after = latest ? shiftPeriod(latest.get('payPeriod') as string, 1) : currentPayPeriod();
  return after > currentPayPeriod() ? after : currentPayPeriod();
}

/**
 * D22, D25, D26: an employee may move from one SBU's payroll to another only at a period boundary P (the first period the
 * destination pays) when no duplicate or missed payment can result. Locking reads serialize with payroll generation.
 * Throws a 409 with an actionable reason; never changes payroll data.
 */
export async function assertPayrollSafeTransfer(
  input: { employeeId: number; fromCompanyId: number; toCompanyId: number; period: string },
  transaction: Transaction,
) {
  const { employeeId, fromCompanyId, toCompanyId, period } = input;
  if (fromCompanyId === toCompanyId) {
    return;
  }
  if (!isPayPeriod(period)) {
    throw ApiError.badRequest('A payroll period in YYYY-MM format is required for an SBU change');
  }
  const lock = { transaction, lock: transaction.LOCK.SHARE };
  const alreadyPaid = await Payroll.findOne({
    where: { employeeId },
    include: [{ ...currentOrPendingBatch, where: { ...PayrollBatch.currentOrPendingScope(), payPeriod: { [Op.gte]: period } } }],
    attributes: [[db.col('PayrollBatch.pay_period'), 'payPeriod'], 'companyId'],
    order: [[PayrollBatch, 'payPeriod', 'ASC']],
    ...lock,
  });
  if (alreadyPaid) {
    throw ApiError.conflict(
      `Payroll for ${alreadyPaid.get('payPeriod')} already includes this employee. The SBU change can take effect only from a later, unpaid period.`,
    );
  }
  const destinationBatch = await PayrollBatch.findOne({
    where: {
      companyId: toCompanyId,
      payPeriod: { [Op.gte]: period },
      ...PayrollBatch.currentOrPendingScope(),
    },
    attributes: ['payPeriod'],
    ...lock,
  });
  if (destinationBatch) {
    throw ApiError.conflict(
      `The destination SBU has already generated payroll for ${destinationBatch.payPeriod}. Complete the transfer before the destination generates that period, or choose a later payroll period.`,
    );
  }
  const hasHistory = await Payroll.findOne({
    where: { employeeId },
    include: [currentOrPendingBatch],
    attributes: ['id'],
    ...lock,
  });
  if (hasHistory) {
    const previous = shiftPeriod(period, -1);
    const settled = await Payroll.findOne({
      where: { employeeId },
      include: [{ ...currentOrPendingBatch, where: { ...PayrollBatch.currentOrPendingScope(), payPeriod: previous } }],
      attributes: ['id'],
      ...lock,
    });
    if (!settled) {
      throw ApiError.conflict(
        `The originating SBU has not yet generated payroll for ${previous}. Complete the transfer after that payroll is generated so no salary is missed.`,
      );
    }
  }
}
