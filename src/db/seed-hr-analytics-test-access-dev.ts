/**
 * Local-only HR Analytics access fixtures. This never grants production access and never treats Staff Movement scopes as
 * general HR authority: each analytics assignment is written explicitly here for the isolated fixture accounts.
 */
import { Op } from 'sequelize';
import { HrOrganizationalScope } from '../dashboard/hr-dashboard/hr-organizational-scope.model';
import { db } from '../db';
import { AuthUtil } from '../features/authentication/auth.utils';
import { Company } from '../features/company/company.model';
import { Employee } from '../features/employee/employee.model';
import { JobRolePermissions } from '../features/permissions/permission.model';
import { User } from '../features/users/user.model';
import { env } from '../config/env';

const EMAIL = (key: string) => `sm.fixture.${key}@example.invalid`;
const HR_EMAILS = [EMAIL('hr.officer'), EMAIL('hr.manager'), EMAIL('hr.narrow')];
const UNSCOPED_EMAIL = EMAIL('hr.unscoped');
const COMPANY_NAMES = ['SM FIXTURE A', 'SM FIXTURE B'];

async function main() {
  if (env.DB_NAME !== 'orbit360_dev' || !['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME)) {
    throw new Error('Local orbit360_dev required');
  }

  const remove = process.argv.includes('--remove');
  await db.transaction(async (transaction) => {
    const users = await User.findAll({ where: { email: { [Op.in]: HR_EMAILS } }, transaction });
    const companies = await Company.findAll({
      where: { name: { [Op.in]: COMPANY_NAMES } },
      order: [['name', 'ASC']],
      transaction,
    });
    if (users.length !== HR_EMAILS.length || companies.length !== COMPANY_NAMES.length) {
      throw new Error('Seed Staff Movement fixtures before HR Analytics access fixtures');
    }
    const byEmail = new Map(users.map((user) => [user.email, user]));
    const fixtureUserIds = users.map((user) => user.id);
    const existingUnscoped = await User.findOne({ where: { email: UNSCOPED_EMAIL }, paranoid: false, transaction });
    if (existingUnscoped) fixtureUserIds.push(existingUnscoped.id);

    if (remove) {
      await HrOrganizationalScope.destroy({ where: { userId: { [Op.in]: fixtureUserIds } }, force: true, transaction });
      await JobRolePermissions.destroy({
        where: { jobRoleId: { [Op.in]: [...new Set(users.map((user) => user.jobRoleId))] }, permission: 'VIEW_HR_ANALYTICS' },
        transaction,
      });
      if (existingUnscoped) {
        await Employee.destroy({ where: { email: UNSCOPED_EMAIL }, force: true, transaction });
        await existingUnscoped.destroy({ force: true, transaction });
      }
      console.log('HR Analytics access fixtures removed.');
      return;
    }

    const roleIds = [...new Set(users.map((user) => user.jobRoleId))];
    await JobRolePermissions.bulkCreate(
      roleIds.map((jobRoleId) => ({ jobRoleId, permission: 'VIEW_HR_ANALYTICS' })),
      { ignoreDuplicates: true, transaction },
    );

    const admin = await User.findOne({ where: { role: 'admin', status: 'ACTIVE' }, transaction });
    if (!admin) throw new Error('An active administrator is required as the fixture grantor');
    const startsOn = '2020-01-01';
    const grant = async (userId: number, companyId: number | null) => {
      await HrOrganizationalScope.findOrCreate({
        where: { userId, companyId, active: true },
        defaults: { userId, companyId, startsOn, active: true, grantedBy: admin.id },
        transaction,
      });
    };
    await grant(byEmail.get(EMAIL('hr.manager'))!.id, null);
    for (const company of companies) await grant(byEmail.get(EMAIL('hr.officer'))!.id, company.id);
    await grant(byEmail.get(EMAIL('hr.narrow'))!.id, companies[0].id);

    if (!existingUnscoped) {
      const templateUser = byEmail.get(EMAIL('hr.narrow'))!;
      const templateEmployee = await Employee.findOne({ where: { email: templateUser.email }, transaction });
      if (!templateEmployee) throw new Error('HR Officer fixture employee is missing');
      const user = await User.create(
        {
          firstName: 'Unscoped',
          lastName: 'HR Officer',
          email: UNSCOPED_EMAIL,
          password: await AuthUtil.hashPassword(env.TEST_PASSWORD),
          role: 'user',
          status: 'ACTIVE',
          jobRoleId: templateUser.jobRoleId,
          departmentId: templateUser.departmentId,
        },
        { transaction },
      );
      const employee = templateEmployee.get({ plain: true }) as any;
      delete employee.id;
      delete employee.createdAt;
      delete employee.updatedAt;
      await Employee.create(
        {
          ...employee,
          email: UNSCOPED_EMAIL,
          firstName: 'Unscoped',
          lastName: 'HR Officer',
          staffId: 'SMF900',
          createdBy: user.id,
          approvedBy: admin.id,
        },
        { transaction },
      );
    }

    console.log('HR Analytics access fixtures created: one-SBU officer, multi-SBU officer, group manager and unscoped officer.');
  });
  await db.close();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await db.close();
  process.exit(1);
});
