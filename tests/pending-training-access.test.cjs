'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op, Sequelize } = require('sequelize');
Object.assign(process.env, { NODE_ENV: 'development', PORT: '3000', DB_NAME: 'test', DB_USER: 'test', DB_PASSWORD: 'test', DB_HOST_NAME: 'localhost', DB_PORT: '3306', DB_TYPE: 'mysql', JWT_SECRET: 'test', TEST_PASSWORD: 'test' });
const db = new Sequelize('mysql://test:test@localhost/test', { logging: false });
const dbPath = require.resolve('../src/db/index.ts');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { db } };
const { AuthorizationRepository } = require('../src/pending-authorization/pending-authorization.repository');
const { AuthorizationService } = require('../src/pending-authorization/pending-authorization.service');
const { EmployeeRepository } = require('../src/features/employee/employee.repository');
const { TrainingRequest } = require('../src/features/training/training-request.model');

const supervisorCondition = { status: 'PENDING_SUPERVISOR_APPROVAL', '$employee.supervisor_id$': 3 };
const hrCondition = { status: 'PENDING_HR_APPROVAL' };
const cases = [
  { label: 'supervisor', isSupervisor: true, canApprove: false, expected: [supervisorCondition] },
  { label: 'HR approver', isSupervisor: false, canApprove: true, expected: [hrCondition] },
  { label: 'HR approver and supervisor', isSupervisor: true, canApprove: true, expected: [supervisorCondition, hrCondition] },
];

test('training lists and counts apply the same stage and supervisor conditions', async () => {
  let listQuery;
  let countQuery;
  TrainingRequest.findAndCountAll = async (query) => { listQuery = query; return { rows: [], count: 0 }; };
  TrainingRequest.count = async (query) => { countQuery = query; return 0; };
  for (const { label, isSupervisor, canApprove, expected } of cases) {
    const trainingScope = { supervisorEmployeeId: isSupervisor ? 3 : undefined, includeHrApprovals: canApprove };
    await AuthorizationRepository.getPendingByModule({ moduleName: 'TRAINING REQUESTS', page: 1, rows: 10, userEmployeeId: 3, userId: 1, limitToDirectReports: !canApprove, trainingScope });
    await AuthorizationRepository.getCountsByModules(['TRAINING_REQUESTS'], 1, 3, trainingScope);
    assert.deepEqual(listQuery.where[Op.or], expected, `${label} list`);
    assert.deepEqual(countQuery.where[Op.or], expected, `${label} count`);
  }
});

test('service derives matching training scopes for counts and lists', async () => {
  let listScope;
  let countScope;
  AuthorizationRepository.getPendingByModule = async ({ trainingScope }) => { listScope = trainingScope; return { rows: [], count: 0 }; };
  AuthorizationRepository.getCountsByModules = async (_modules, _userId, _employeeId, trainingScope) => { countScope = trainingScope; return []; };
  for (const { isSupervisor, canApprove } of cases) {
    EmployeeRepository.readWithNoCompany = async () => ({ count: isSupervisor ? 1 : 0 });
    const permissions = canApprove ? ['APPROVE_TRAINING_REQUESTS'] : [];
    await AuthorizationService.getBadgeCounts(permissions, 1, 3);
    await AuthorizationService.getPendingModuleItems({ moduleName: 'training requests', page: 1, rows: 10, userId: 1, userEmployeeId: 3, isUserAdmin: false, usersPermissions: [...permissions], userIsSupervisor: isSupervisor });
    assert.deepEqual(listScope, countScope);
    assert.deepEqual(listScope, { supervisorEmployeeId: isSupervisor ? 3 : undefined, includeHrApprovals: canApprove });
  }
});

test('employees without a supervisor role or approval permission cannot access the training queue', async () => {
  await assert.rejects(AuthorizationService.getPendingModuleItems({ moduleName: 'training requests', page: 1, rows: 10, userId: 1, userEmployeeId: 3, isUserAdmin: false, usersPermissions: [], userIsSupervisor: false }), { code: 403 });
});
