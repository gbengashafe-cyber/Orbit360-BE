/**
 * Repeatable synthetic Staff Movement fixtures for local live testing (Revisions 3–6).
 *
 *   npm run seed:staff-movement:fixtures            # create (idempotent: refuses if already present)
 *   npm run seed:staff-movement:fixtures -- --remove # remove every fixture row, including requests made with them
 *
 * Creates two synthetic SBUs ("SM FIXTURE A", "SM FIXTURE B"), departments, dedicated job roles with explicit
 * permissions, people and HR scope grants. Existing companies, job roles, accounts and payroll are never modified.
 * Every account signs in with TEST_PASSWORD from .env (never printed).
 */
import { Op, QueryTypes } from 'sequelize';
import { db } from './index';
import { env } from '../config/env';
import { AuthUtil } from '../features/authentication/auth.utils';
import { Company } from '../features/company/company.model';
import { Department } from '../features/department/department.model';
import { JobRole } from '../features/job-role/job-role.model';
import { JobRolePermissions } from '../features/permissions/permission.model';
import { User } from '../features/users/user.model';
import { Employee } from '../features/employee/employee.model';
import { MovementHrScope } from '../features/staff-movement/staff-movement.models';

const COMPANIES = ['SM FIXTURE A', 'SM FIXTURE B'];
const EMAIL = (key: string) => `sm.fixture.${key}@example.invalid`;
const ROLE_PREFIX = 'SM Fixture ';
const ROLES: Record<string, string[]> = {
  Staff: [],
  Supervisor: ['SUPERVISE_EMPLOYEES'],
  'HR Officer': ['REVIEW_STAFF_MOVEMENT'],
  'HR Manager': ['APPROVE_STAFF_MOVEMENT'],
};
// key, display name, SBU index, department key, role, supervisor key
const PEOPLE: Array<[string, string, number, string, string, string | null]> = [
  ['initiator', 'Initiating Supervisor', 0, 'source', 'Supervisor', null],
  ['subject.same', 'Same SBU Subject', 0, 'source', 'Staff', 'initiator'],
  ['subject.cross', 'Cross SBU Subject', 0, 'source', 'Staff', 'initiator'],
  ['subject.lead', 'Subject With Reports', 0, 'source', 'Supervisor', 'initiator'],
  ['lead.report', 'Report Of Subject', 0, 'source', 'Staff', 'subject.lead'],
  ['receiver.same', 'New Supervisor Same SBU', 0, 'target', 'Supervisor', null], // newly appointed, no reports
  ['receiver.cross', 'Receiving Supervisor Other SBU', 1, 'remote', 'Supervisor', null],
  ['employee', 'Ordinary Employee', 0, 'target', 'Staff', null], // not eligible as receiver
  ['hr.officer', 'HR Officer Both SBUs', 0, 'hr', 'HR Officer', null],
  ['hr.manager', 'HR Manager Both SBUs', 0, 'hr', 'HR Manager', null],
  ['hr.narrow', 'HR Officer SBU A Only', 0, 'hr', 'HR Officer', null],
];
const DEPARTMENTS: Array<[string, number, string]> = [
  ['source', 0, 'Fixture Source'],
  ['target', 0, 'Fixture Target'],
  ['hr', 0, 'Fixture HR'],
  ['remote', 1, 'Fixture Remote'],
];

async function main() {
  if (env.DB_NAME !== 'orbit360_dev' || !['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME)) {
    throw new Error('Local orbit360_dev required');
  }
  const remove = process.argv.includes('--remove');
  await db.transaction(async (transaction) => {
    const opt = { transaction };
    const companies = await Company.findAll({ where: { name: { [Op.in]: COMPANIES } }, ...opt });
    if (remove) {
      if (!companies.length) {
        return console.log('No Staff Movement fixtures present.');
      }
      const companyIds = companies.map((company) => company.id);
      const fixtureEmployees = await Employee.findAll({
        where: {
          [Op.or]: [{ companyId: { [Op.in]: companyIds } }, { email: { [Op.in]: PEOPLE.map(([key]) => EMAIL(key)) } }],
        },
        attributes: ['email'],
        ...opt,
      });
      const r = {
        companies: companyIds,
        emails: [...new Set([...PEOPLE.map(([key]) => EMAIL(key)), ...fixtureEmployees.map(({ email }) => email)])],
        requestIds: [] as number[],
      };
      const q = (sql: string) => db.query(sql, { replacements: r, transaction });
      const emps = 'SELECT id FROM employees WHERE email IN (:emails)';
      const users = 'SELECT id FROM users WHERE email IN (:emails)';
      const affectedRequests = await db.query<{ id: number }>(
        `SELECT DISTINCT request_id AS id
           FROM (
             SELECT r.id AS request_id
               FROM sm_requests r
               LEFT JOIN sm_request_details d ON d.id = r.id
              WHERE r.employee_id IN (${emps})
                 OR r.initiated_by IN (${users})
                 OR d.current_supervisor_id IN (${emps})
                 OR d.receiving_supervisor_id IN (${emps})
             UNION
             SELECT request_id FROM sm_approval_decisions WHERE actor_user_id IN (${users})
             UNION
             SELECT request_id FROM sm_resumptions
              WHERE confirmed_by_user_id IN (${users}) OR confirmed_by_employee_id IN (${emps})
           ) affected`,
        { replacements: r, transaction, type: QueryTypes.SELECT },
      );
      r.requestIds = affectedRequests.map(({ id }) => id);
      const reqs = r.requestIds.length
        ? 'SELECT id FROM sm_requests WHERE id IN (:requestIds)'
        : 'SELECT id FROM sm_requests WHERE 1 = 0';
      await q(`DELETE FROM sm_resumptions WHERE request_id IN (${reqs})`);
      await q(`DELETE FROM sm_approval_decisions WHERE request_id IN (${reqs})`);
      await q(`DELETE FROM sm_assignment_snapshots WHERE request_id IN (${reqs})`);
      await q(`DELETE FROM sm_audit_events WHERE actor_user_id IN (${users})`);
      await q(`DELETE FROM sm_request_details WHERE id IN (${reqs})`);
      await q(`DELETE FROM sm_requests WHERE id IN (SELECT id FROM (${reqs}) x)`);
      await q(`DELETE FROM sm_hr_scopes WHERE user_id IN (${users}) OR company_id IN (:companies)`);
      await q(`DELETE FROM employee_assignment_history WHERE employee_id IN (${emps})`);
      await q(`DELETE FROM notifications WHERE recipient_user_id IN (${users}) OR actor_user_id IN (${users})`);
      await q(`DELETE FROM notification_preferences WHERE user_id IN (${users})`);
      await q(`DELETE FROM refresh_tokens WHERE user_id IN (${users})`);
      await q(`DELETE FROM payrolls WHERE employee_id IN (${emps}) OR company_id IN (:companies)`);
      await q('DELETE FROM payroll_batches WHERE company_id IN (:companies)');
      await q(`DELETE FROM training_requests WHERE employee_id IN (${emps})`);
      await q(`DELETE FROM leaves WHERE employee_id IN (${emps})`);
      await q(`DELETE FROM leave_balances WHERE employee_id IN (${emps})`);
      await q(`UPDATE employees SET supervisor_id = NULL WHERE email IN (:emails)`);
      await q('DELETE FROM employees WHERE email IN (:emails)');
      const accounts = await User.findAll({ where: { email: { [Op.in]: r.emails } }, attributes: ['id'], ...opt });
      const accountIds = accounts.map((u) => String(u.id));
      if (accountIds.length) {
        await db.query("DELETE FROM audit_logs WHERE entity = 'user' AND entity_id IN (:accountIds)", {
          replacements: { accountIds },
          transaction,
        });
      }
      await q('DELETE FROM users WHERE email IN (:emails)');
      await q(
        'DELETE FROM job_role_permissions WHERE job_role_id IN (SELECT id FROM job_roles WHERE department_id IN (SELECT id FROM departments WHERE company_id IN (:companies)))',
      );
      await q('DELETE FROM job_roles WHERE department_id IN (SELECT id FROM departments WHERE company_id IN (:companies))');
      await q('DELETE FROM departments WHERE company_id IN (:companies)');
      await q('DELETE FROM companies WHERE id IN (:companies)');
      return console.log('Staff Movement fixtures removed.');
    }
    if (companies.length) {
      throw new Error('Fixtures already exist. Run with --remove first to recreate them.');
    }
    const sbu = [await Company.create({ name: COMPANIES[0] }, opt), await Company.create({ name: COMPANIES[1] }, opt)];
    const dept: Record<string, Department> = {};
    for (const [key, i, name] of DEPARTMENTS) {
      dept[key] = await Department.create({ name, companyId: sbu[i].id }, opt);
    }
    const role: Record<string, number> = {};
    for (const [title, permissions] of Object.entries(ROLES)) {
      role[title] = (await JobRole.create({ title: ROLE_PREFIX + title, departmentId: dept.hr.id }, opt)).id;
      for (const permission of permissions) {
        await JobRolePermissions.create({ jobRoleId: role[title], permission }, opt);
      }
    }
    const password = await AuthUtil.hashPassword(env.TEST_PASSWORD);
    const ids: Record<string, { user: number; employee: number }> = {};
    for (const [key, name, i, d, r, supervisor] of PEOPLE) {
      const [first, ...rest] = name.split(' ');
      const user = await User.create(
        {
          email: EMAIL(key),
          firstName: first,
          lastName: rest.join(' '),
          password,
          status: 'ACTIVE',
        },
        opt,
      );
      await db.query(
        "INSERT INTO employees (company_id,department_id,job_role_id,created_by,staff_id,email,first_name,last_name,phone,dob,hire_date,annual_basic_salary,nhf_applicable,status,supervisor_id,bank_name,account_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'00000000000','1990-01-01','2020-01-01',1200000,0,'ACTIVE',?,'FIXTURE BANK','FIXTURE ACCOUNT',NOW(),NOW())",
        {
          replacements: [
            sbu[i].id,
            dept[d].id,
            role[r],
            user.id,
            'SMF' + String(Object.keys(ids).length + 1).padStart(3, '0'),
            EMAIL(key),
            first,
            rest.join(' '),
            supervisor ? ids[supervisor].employee : null,
          ],
          type: QueryTypes.INSERT,
          transaction,
        },
      );
      ids[key] = { user: user.id, employee: (await Employee.findOne({ where: { email: EMAIL(key) }, ...opt }))!.id };
      await user.update({ employeeId: ids[key].employee }, opt);
    }
    const grant = (key: string, authority: string, companyId: number) =>
      MovementHrScope.create(
        { userId: ids[key].user, authority, companyId, startsOn: '2020-01-01', active: true, grantedBy: ids[key].user },
        opt,
      );
    for (const s of sbu) {
      await grant('hr.officer', 'HR_OFFICER', s.id);
      await grant('hr.manager', 'HR_MANAGER', s.id);
    }
    await grant('hr.narrow', 'HR_OFFICER', sbu[0].id);
    console.log('Staff Movement fixtures created. Sign in with TEST_PASSWORD:');
    for (const [key, name] of PEOPLE) {
      console.log(`  ${EMAIL(key).padEnd(44)} ${name}`);
    }
  });
  await db.close();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await db.close();
  process.exit(1);
});
