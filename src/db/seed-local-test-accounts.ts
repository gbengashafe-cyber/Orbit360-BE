import { Transaction } from 'sequelize';
import { db } from '.';
import { env } from '../config/env';
import { AuthRepository } from '../features/authentication/auth.repository';
import { AuthUtil } from '../features/authentication/auth.utils';
import { Company } from '../features/company/company.model';
import { Department } from '../features/department/department.model';
import { Employee } from '../features/employee/employee.model';
import { JobRole } from '../features/job-role/job-role.model';
import { JobRoleRepository } from '../features/job-role/job-role.repository';
import { User } from '../features/users/user.model';

const DATABASE_NAME = 'orbit360_dev';
const TEST_PASSWORD = 'password';

const accounts = [
  {
    label: 'HR Manager',
    email: 'test-hr-manager@gmail.com',
    firstName: 'Test',
    lastName: 'HR Manager',
    staffId: 'TSTHRM001',
    jobRole: 'Chief Human Resource Manager',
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

  const jobRole = await JobRole.findOne({
    where: { title: account.jobRole, departmentId: department.id },
    transaction,
  });
  if (!jobRole) throw new Error(`Required job role not found: ${account.jobRole}`);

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

  const creator = await User.findOne({ where: { email: 'admin@orbit360.com' } });
  if (!creator) throw new Error('Existing admin@orbit360.com account is required as employee creator');

  const password = await AuthUtil.hashPassword(env.TEST_PASSWORD);
  const seeded = await db.transaction(async (transaction) => {
    const results: Awaited<ReturnType<typeof seedAccount>>[] = [];
    for (const account of accounts) results.push(await seedAccount(account, company, creator, password, transaction));

    const supervisor = results.find(({ account }) => account.label === 'Supervisor')?.employee;
    const employee = results.find(({ account }) => account.label === 'Employee')?.employee;
    const hrManager = results.find(({ account }) => account.label === 'HR Manager')?.employee;
    const hrOfficer = results.find(({ account }) => account.label === 'HR Officer')?.employee;
    if (!supervisor || !employee || !hrManager || !hrOfficer) throw new Error('Unable to establish reporting lines');

    await employee.update({ supervisorId: supervisor.id }, { transaction });
    await hrOfficer.update({ supervisorId: hrManager.id }, { transaction });
    return results;
  });

  console.log(`Seeded ${seeded.length} local test accounts in ${DATABASE_NAME}.`);
  for (const { account, user, employee, jobRole } of seeded) {
    const authenticated = Boolean(await AuthRepository.findLoginUser(account.email, env.TEST_PASSWORD));
    const permissions = await JobRoleRepository.getJobRolePermissions(jobRole.id);
    const supervisor = employee.supervisorId ? await Employee.findByPk(employee.supervisorId) : null;
    console.log(
      JSON.stringify({
        account: account.label,
        email: account.email,
        authenticated,
        systemRole: user.role,
        jobRole: jobRole.title,
        permissions: permissions.sort(),
        employeeId: employee.id,
        supervisor: supervisor ? { id: supervisor.id, email: supervisor.email } : null,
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
