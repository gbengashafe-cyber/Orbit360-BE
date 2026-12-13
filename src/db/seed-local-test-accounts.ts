import { QueryTypes, Transaction } from 'sequelize';
import { db } from '.';
import { env } from '../config/env';
import { AuthRepository } from '../features/authentication/auth.repository';
import { AuthUtil } from '../features/authentication/auth.utils';
import { Company } from '../features/company/company.model';
import { Department } from '../features/department/department.model';
import { Employee } from '../features/employee/employee.model';
import { JobRole } from '../features/job-role/job-role.model';
import { JobRoleRepository } from '../features/job-role/job-role.repository';
import { JobRolePermissions } from '../features/permissions/permission.model';
import { User } from '../features/users/user.model';

const DATABASE_NAME = 'orbit360_dev';
// eslint-disable-next-line sonarjs/no-hardcoded-passwords -- fixed synthetic credential for local-only fixtures
const TEST_PASSWORD = 'password';
const TEST_ROLE_PREFIX = 'Orbit360 Local Test';
const TEST_PERMISSIONS = {
  // Case intake uses GET /employees, which is protected by LIST_EMPLOYEES.
  officer: ['INITIATE_DISCIPLINARY', 'MANAGE_DISCIPLINARY', 'LIST_EMPLOYEES'],
  manager: ['VIEW_DISCIPLINARY', 'APPROVE_DISCIPLINARY'],
} as const;
const KPI_TEST_PERMISSIONS = {
  officer: ['VIEW_KPI_KPI_LIBRARY', 'MANAGE_KPI_LIBRARY'],
  manager: ['VIEW_KPI_KPI_LIBRARY', 'APPROVE_KPI_LIBRARY'],
} as const;
const LOCAL_CONFIGURATION = [
  {
    group: 'DC Decisions',
    key: 'WARNING',
    value: {
      name: 'Written Warning',
      requiresImplementation: true,
      isFinalOutcome: true,
      descriptions: ['Written warning issued'],
    },
    order: 1,
  },
] as const;

const accounts = [
  {
    label: 'HR Manager',
    email: 'test-hr-manager@gmail.com',
    firstName: 'Test',
    lastName: 'HR Manager',
    staffId: 'TSTHRM001',
    jobRole: 'Chief Human Resource Manager',
    testRole: `${TEST_ROLE_PREFIX} HR Manager`,
    disciplinaryPermissions: TEST_PERMISSIONS.manager,
    department: 'Group - Human Resources',
    gender: 'F' as const,
  },
  {
    label: 'HR Officer',
    email: 'test-hr@gmail.com',
    firstName: 'Test',
    lastName: 'HR Officer',
    staffId: 'TSTHRO002',
    jobRole: 'Compensation and Benefits Officer',
    testRole: `${TEST_ROLE_PREFIX} HR Officer`,
    disciplinaryPermissions: TEST_PERMISSIONS.officer,
    department: 'Group - Human Resources',
    gender: 'F' as const,
  },
  {
    label: 'Supervisor',
    email: 'test-supervisor@gmail.com',
    firstName: 'Test',
    lastName: 'Supervisor',
    staffId: 'TSTSUP003',
    jobRole: 'Head - Customer Care',
    department: 'Operations',
    gender: 'M' as const,
    testRole: null,
    disciplinaryPermissions: [],
  },
  {
    label: 'Employee',
    email: 'test-employee@gmail.com',
    firstName: 'Test',
    lastName: 'Employee',
    staffId: 'TSTEMP004',
    jobRole: 'Cash/Teller',
    department: 'Operations',
    gender: 'M' as const,
    testRole: null,
    disciplinaryPermissions: [],
  },
];

const employeeDefaults = {
  phone: '08000000000',
  dob: new Date('1990-01-01'),
  nationality: 'Nigerian',
  address: 'ORBIT 360 LOCAL DEVELOPMENT TEST DATA',
  hireDate: new Date('2024-01-01'),
  status: 'ACTIVE' as const,
  annualBasicSalary: 1_200_000,
  annualHousingAllowance: 240_000,
  annualTransportAllowance: 120_000,
  annualLeaveAllowance: 60_000,
  annualOtherAllowances: 0,
  bankName: 'TEST BANK',
  bankCode: '000',
  accountNumber: '0000000000',
  accountName: 'ORBIT 360 TEST ACCOUNT',
  beneficiaryName: 'Test Beneficiary',
  beneficiaryRelationship: 'Other',
  beneficiaryPhone: '08000000001',
  nokName: 'Test Next Of Kin',
  nokRelationship: 'Other',
  nokPhone: '08000000002',
  nokAddress: 'ORBIT 360 LOCAL DEVELOPMENT TEST DATA',
  leaveEntitlement: 15,
  nhfApplicable: false,
  annualRentAmount: 0,
  shouldCreateUser: false,
};

async function seedAccount(
  account: (typeof accounts)[number],
  company: Company,
  creator: User,
  password: string,
  transaction: Transaction,
) {
  const department = await Department.findOne({ where: { name: account.department }, transaction });
  if (!department) throw new Error(`Required department not found: ${account.department}`);

  const jobRole = account.testRole
    ? (
        await JobRole.findOrCreate({
          where: { title: account.testRole, departmentId: department.id },
          defaults: { title: account.testRole, description: 'Synthetic local acceptance role', departmentId: department.id },
          transaction,
        })
      )[0]
    : await JobRole.findOne({ where: { title: account.jobRole, departmentId: department.id }, transaction });
  if (!jobRole) throw new Error(`Required job role not found: ${account.jobRole}`);

  for (const permission of account.disciplinaryPermissions) {
    await JobRolePermissions.findOrCreate({
      where: { jobRoleId: jobRole.id, permission },
      defaults: { jobRoleId: jobRole.id, permission },
      transaction,
    });
  }
  let kpiPermissions: readonly string[] = [];
  if (account.label === 'HR Officer') kpiPermissions = KPI_TEST_PERMISSIONS.officer;
  if (account.label === 'HR Manager') kpiPermissions = KPI_TEST_PERMISSIONS.manager;
  for (const permission of kpiPermissions) {
    await JobRolePermissions.findOrCreate({
      where: { jobRoleId: jobRole.id, permission },
      defaults: { jobRoleId: jobRole.id, permission },
      transaction,
    });
  }

  const userValues = {
    firstName: account.firstName,
    lastName: account.lastName,
    password,
    role: 'user' as const,
    status: 'ACTIVE' as const,
    jobRoleId: jobRole.id,
    departmentId: department.id,
  };
  const [user, userCreated] = await User.findOrCreate({
    where: { email: account.email },
    defaults: { email: account.email, ...userValues },
    transaction,
  });
  if (!userCreated) await user.update(userValues, { transaction });

  const employeeValues = {
    ...employeeDefaults,
    firstName: account.firstName,
    lastName: account.lastName,
    staffId: account.staffId,
    gender: account.gender,
    companyId: company.id,
    departmentId: department.id,
    jobRoleId: jobRole.id,
    createdBy: creator.id,
  };
  const [employee, employeeCreated] = await Employee.findOrCreate({
    where: { email: account.email },
    defaults: { email: account.email, ...employeeValues },
    transaction,
  });
  if (!employeeCreated) await employee.update(employeeValues, { transaction });

  return { account, user, employee, jobRole };
}

async function seed() {
  if (env.NODE_ENV === 'production' || env.DB_NAME !== DATABASE_NAME || db.getDatabaseName() !== DATABASE_NAME) {
    throw new Error(`This seed may run only against the local ${DATABASE_NAME} database`);
  }
  if (env.TEST_PASSWORD !== TEST_PASSWORD) {
    throw new Error('TEST_PASSWORD in .env must match the requested local test password');
  }

  await db.authenticate();
  const company = await Company.findOne({ where: { name: 'MFB' } });
  if (!company) throw new Error('Required company not found: MFB');

  const accountEmails = accounts.map((account) => account.email);
  const testRoleTitles = accounts.flatMap((account) => (account.testRole ? [account.testRole] : []));

  if (process.argv.includes('--cleanup')) {
    await db.authenticate();
    await db.transaction(async (transaction) => {
      const employees = await Employee.findAll({ where: { email: accountEmails }, transaction });
      if (employees.length) {
        await Employee.update({ supervisorId: null as any }, { where: { email: accountEmails }, transaction });
        await Employee.destroy({ where: { email: accountEmails }, transaction, force: true });
      }
      await User.destroy({ where: { email: accountEmails }, transaction, force: true });
      const testRoles = await JobRole.findAll({ where: { title: testRoleTitles }, transaction });
      if (testRoles.length) {
        await JobRolePermissions.destroy({ where: { jobRoleId: testRoles.map((role) => role.id) }, transaction, force: true });
        await JobRole.destroy({ where: { id: testRoles.map((role) => role.id) }, transaction, force: true });
      }
      await db.query(
        'DELETE FROM disciplinary_configuration WHERE company_id=:company AND config_group=:group AND config_key IN (:keys)',
        {
          replacements: {
            company: company.id,
            group: 'DC Decisions',
            keys: LOCAL_CONFIGURATION.map((item) => item.key),
          },
          transaction,
        },
      );
    });
    console.log(`Cleaned up ${accountEmails.length} local test-account fixtures from ${DATABASE_NAME}.`);
    return;
  }

  const creator = await User.findOne({ where: { email: 'admin@orbit360.com' } });
  if (!creator) throw new Error('Existing admin@orbit360.com account is required as employee creator');

  const password = await AuthUtil.hashPassword(env.TEST_PASSWORD);
  const seeded = await db.transaction(async (transaction) => {
    const results: Awaited<ReturnType<typeof seedAccount>>[] = [];
    for (const account of accounts) results.push(await seedAccount(account, company, creator, password, transaction));

    const supervisor = results.find(({ account }) => account.label === 'Supervisor')?.employee;
    const employee = results.find(({ account }) => account.label === 'Employee')?.employee;
    const hrManager = results.find(({ account }) => account.label === 'HR Manager')?.employee;
    const hrOfficerResult = results.find(({ account }) => account.label === 'HR Officer');
    const hrOfficer = hrOfficerResult?.employee;
    if (!supervisor || !employee || !hrManager || !hrOfficer) throw new Error('Unable to establish reporting lines');

    await employee.update({ supervisorId: supervisor.id }, { transaction });
    await hrOfficer.update({ supervisorId: hrManager.id }, { transaction });
    for (const item of LOCAL_CONFIGURATION)
      await db.query(
        `INSERT INTO disciplinary_configuration (company_id,config_group,config_key,config_value_json,is_active,display_order,created_by)
         VALUES (:company,:group,:key,:value,1,:order,:uid)
         ON DUPLICATE KEY UPDATE config_value_json=VALUES(config_value_json),is_active=1,display_order=VALUES(display_order),updated_by=VALUES(created_by),updated_at=NOW()`,
        {
          replacements: {
            company: company.id,
            group: item.group,
            key: item.key,
            value: JSON.stringify(item.value),
            order: item.order,
            uid: hrOfficerResult?.user.id,
          },
          transaction,
          type: QueryTypes.INSERT,
        },
      );
    return results;
  });

  console.log(`Seeded ${seeded.length} local test accounts in ${DATABASE_NAME}.`);
  for (const { account, user, employee, jobRole } of seeded) {
    const authenticated = Boolean(await AuthRepository.findLoginUser(account.email, env.TEST_PASSWORD));
    const permissions = await JobRoleRepository.getJobRolePermissions(jobRole.id);
    const sortedPermissions = [...permissions];
    sortedPermissions.sort((left, right) => left.localeCompare(right));
    const supervisor = employee.supervisorId ? await Employee.findByPk(employee.supervisorId) : null;
    console.log(
      JSON.stringify({
        account: account.label,
        email: account.email,
        authenticated,
        systemRole: user.role,
        jobRole: jobRole.title,
        permissions: sortedPermissions,
        employeeId: employee.id,
        supervisor: supervisor ? { id: supervisor.id, email: supervisor.email } : null,
        fixture: 'disciplinary-local-acceptance',
      }),
    );
  }
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => db.close());
