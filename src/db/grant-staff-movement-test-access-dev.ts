/**
 * Local development only: grant Staff Movement access to the designated local test roles and accounts.
 *
 *   npm run seed:staff-movement:test-access              # grant (idempotent)
 *   npm run seed:staff-movement:test-access -- --remove  # revoke what this script grants
 *
 * Job-role permissions follow the seed role mapping (setup-seed-db*.ts):
 *   - HR Officer role "Compensation and Benefits Officer" → REVIEW_STAFF_MOVEMENT + VIEW_HR_ANALYTICS
 *   - HR Manager role "Chief Human Resource Manager"      → APPROVE_STAFF_MOVEMENT + VIEW_HR_ANALYTICS
 *   - Supervisor role "Head - Customer Care"               → SUPERVISE_EMPLOYEES
 * Ordinary employee roles (for example "Cash/Teller") receive nothing.
 * D20: permissions alone grant no request access. Explicit per-SBU scope rows (never group-wide) are created only for
 * the local test HR accounts below. Other accounts sharing those job roles get the permission but no scope.
 * HR Analytics is also explicit: the local HR Officer gets only the SBU on their employee record, while the local HR
 * Manager gets a persisted group-wide assignment. No title- or department-based runtime fallback is introduced.
 */
import { Op } from 'sequelize';
import { HrOrganizationalScope } from '../dashboard/hr-dashboard/hr-organizational-scope.model';
import { db } from './index';
import { env } from '../config/env';
import { Company } from '../features/company/company.model';
import { Employee } from '../features/employee/employee.model';
import { JobRole } from '../features/job-role/job-role.model';
import { JobRolePermissions } from '../features/permissions/permission.model';
import { User } from '../features/users/user.model';
import { MovementAudit, MovementHrScope } from '../features/staff-movement/staff-movement.models';

const ROLE_GRANTS: Array<[string, string]> = [
  ['Compensation and Benefits Officer', 'REVIEW_STAFF_MOVEMENT'],
  ['Compensation and Benefits Officer', 'VIEW_HR_ANALYTICS'],
  ['Chief Human Resource Manager', 'APPROVE_STAFF_MOVEMENT'],
  ['Chief Human Resource Manager', 'VIEW_HR_ANALYTICS'],
  ['Head - Customer Care', 'SUPERVISE_EMPLOYEES'],
];
const SCOPED_ACCOUNTS: Array<[string, 'HR_OFFICER' | 'HR_MANAGER', 'OWN_SBU' | 'GROUP_WIDE']> = [
  ['test-hr@gmail.com', 'HR_OFFICER', 'OWN_SBU'],
  ['test-hr-manager@gmail.com', 'HR_MANAGER', 'GROUP_WIDE'],
];
const TEST_ASSIGNMENT_STARTS_ON = '2020-01-01';

async function main() {
  if (env.DB_NAME !== 'orbit360_dev' || !['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME)) {
    throw new Error('Local orbit360_dev required');
  }
  const remove = process.argv.includes('--remove');
  await db.transaction(async (transaction) => {
    const admin = await User.findOne({
      where: { profileType: 'ADMIN', permissionSet: 'USER_ADMIN', status: 'ACTIVE' },
      order: [['id', 'ASC']],
      transaction,
    });
    if (!admin) {
      throw new Error('An active admin account is required to attribute the grants');
    }
    for (const [title, permission] of ROLE_GRANTS) {
      const roles = await JobRole.findAll({ where: { title }, transaction });
      if (roles.length !== 1) {
        throw new Error(`Expected exactly one job role titled "${title}", found ${roles.length}`);
      }
      const where = { jobRoleId: roles[0].id, permission };
      if (remove) {
        await JobRolePermissions.destroy({ where, transaction });
      } else if (!(await JobRolePermissions.findOne({ where, transaction }))) {
        await JobRolePermissions.create(where, { transaction });
      }
      console.log(`${remove ? 'Revoked' : 'Granted'} ${permission} → ${title}`);
    }
    const companies = await Company.findAll({ attributes: ['id', 'name'], order: [['id', 'ASC']], transaction });
    for (const [email, authority, analyticsCoverage] of SCOPED_ACCOUNTS) {
      const user = await User.findOne({ where: { email, status: 'ACTIVE' }, transaction });
      if (!user) {
        console.log(`Skipped ${email}: no active account`);
        continue;
      }
      const employee = await Employee.findOne({ where: { email }, attributes: ['companyId'], transaction });
      if (!employee) {
        throw new Error(`Active employee record required for ${email}`);
      }
      const analyticsCompanyId = analyticsCoverage === 'GROUP_WIDE' ? null : employee.companyId;
      if (remove) {
        await db.query('DELETE FROM sm_hr_scopes WHERE user_id = ? AND authority = ? AND granted_by = ?', {
          replacements: [user.id, authority, admin.id],
          transaction,
        });
        await HrOrganizationalScope.destroy({
          where: {
            userId: user.id,
            companyId: analyticsCompanyId,
            startsOn: TEST_ASSIGNMENT_STARTS_ON,
            grantedBy: admin.id,
          },
          force: true,
          transaction,
        });
        console.log(`Removed ${authority} scope for ${email}`);
        console.log(`Removed HR Analytics ${analyticsCoverage} scope for ${email}`);
        continue;
      }
      for (const company of companies) {
        const existing = await MovementHrScope.findOne({
          where: { userId: user.id, authority, companyId: company.id, active: true, endsOn: { [Op.is]: null } },
          transaction,
        });
        if (existing) {
          continue;
        }
        const row = await MovementHrScope.create(
          { userId: user.id, authority, companyId: company.id, startsOn: '2020-01-01', active: true, grantedBy: admin.id },
          { transaction },
        );
        await MovementAudit.create(
          {
            actorUserId: admin.id,
            resource: 'sm_hr_scopes',
            recordId: row.get('id'),
            action: 'GRANT',
            changes: { userId: user.id, authority, companyId: company.id, source: 'local test setup' },
          },
          { transaction },
        );
      }
      console.log(`${authority} scope for ${email}: ${companies.map((c) => c.name).join(', ')}`);
      await HrOrganizationalScope.findOrCreate({
        where: { userId: user.id, companyId: analyticsCompanyId, active: true },
        defaults: {
          userId: user.id,
          companyId: analyticsCompanyId,
          startsOn: TEST_ASSIGNMENT_STARTS_ON,
          active: true,
          grantedBy: admin.id,
        },
        transaction,
      });
      console.log(
        `HR Analytics scope for ${email}: ${analyticsCoverage === 'GROUP_WIDE' ? 'group-wide' : `SBU ${employee.companyId}`}`,
      );
    }
  });
  await db.close();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await db.close();
  process.exit(1);
});
