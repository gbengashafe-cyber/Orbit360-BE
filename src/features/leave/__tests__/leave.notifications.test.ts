import assert from 'node:assert/strict';
import { after, afterEach, describe, it, mock } from 'node:test';
import { Op } from 'sequelize';
import { db } from '../../../db';
import { Employee } from '../../employee/employee.model';
import { NotificationService } from '../../notifications/notification.service';
import { Leave } from '../leave.model';
import { LeaveBalance } from '../leave-balance.model';
import { LeaveController } from '../leave.controller';
import { LeaveBalanceService } from '../leave-balance.service';

const SUBMITTED_AT = new Date('2026-12-02T10:00:00.000Z');
const FUTURE_START = '2026-12-10';
const FUTURE_END = '2026-12-12';
const TX = { id: 'leave-test-transaction' } as any;
const afterCommitCalls: { transaction: unknown; eventType: string; payload: unknown }[] = [];

const response = () => {
  const res: any = {};
  res.status = (status: number) => {
    res.statusCode = status;
    return res;
  };
  res.json = (body: unknown) => {
    res.body = body;
    return res;
  };
  return res;
};

const leaveRecord = (overrides: Record<string, unknown> = {}) =>
  Leave.build({
    id: 501,
    employeeId: 21,
    status: 'PENDING_APPROVAL',
    startDate: new Date(`${FUTURE_START}T00:00:00.000Z`),
    endDate: new Date(`${FUTURE_END}T00:00:00.000Z`),
    createdAt: SUBMITTED_AT,
    covering_employee_id: 33,
    ...overrides,
  } as any);

const mockTransaction = () =>
  mock.method(db, 'transaction', async (callback: (transaction: any) => Promise<unknown>) => callback(TX) as any);

const mockAfterCommit = () =>
  mock.method(NotificationService, 'notifyAfterCommit', (transaction: any, eventType: string, payload: unknown) => {
    afterCommitCalls.push({ transaction, eventType, payload });
  });

afterEach(() => {
  mock.restoreAll();
  afterCommitCalls.length = 0;
});

after(() => db.close());

describe('leave notification integration', () => {
  it('notifies the requester after leave submission succeeds', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-02T10:00:00Z') });
    mockTransaction();
    const employee = { id: 21, email: 'ada@example.com' };
    const created = leaveRecord({ id: 501, createdAt: SUBMITTED_AT });
    const notifyCalls: { eventType: string; payload: unknown }[] = [];
    mock.method(Employee, 'findOne', async () => employee as any);
    mock.method(Leave, 'create', async () => created as any);
    mock.method(Leave, 'findByPk', async () => created as any);
    mock.method(LeaveBalance, 'findOne', async () => null);
    mock.method(LeaveBalanceService, 'requireAvailable', async () => ({ totalDays: 15, remainingDays: 15 }) as any);
    mock.method(NotificationService, 'notify', async (eventType: string, payload: any) => {
      notifyCalls.push({ eventType, payload });
      return { eventType, status: 'delivered', deliveries: [] } as any;
    });

    const req = {
      body: {
        startDate: FUTURE_START,
        endDate: FUTURE_END,
        type: 'annual',
        covering_employee_id: 33,
      },
      files: [],
      user: { id: 91, email: employee.email },
    } as any;
    const res = response();

    await LeaveController.create(req, res);

    assert.equal(res.statusCode, 201);
    assert.deepEqual(notifyCalls, [
      {
        eventType: 'LEAVE_APPLIED',
        payload: { leaveId: 501, requesterEmployeeId: 21, submittedAt: SUBMITTED_AT, actorUserId: 91 },
      },
      { eventType: 'LEAVE_REVIEW', payload: { recordId: 501, employeeId: 21 } },
    ]);
  });

  it('notifies the requester and assigned reliever only after approved state transition', async () => {
    const leave = leaveRecord();
    mock.method(
      LeaveBalanceService,
      'requireAvailable',
      async () => ({ usedDays: 0, remainingDays: 15, update: async () => {} }) as any,
    );
    const dispatchOrder: string[] = [];
    mockTransaction();
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Employee, 'findByPk', async () => ({ id: 21, supervisorId: 8, firstName: 'Ada', lastName: 'Obi' }) as any);
    mock.method(Leave, 'update', async (_values: unknown, options: any) => {
      dispatchOrder.push(`leave:${options.where.status}`);
      return [1] as any;
    });
    mock.method(Employee, 'update', async () => [1] as any);
    mock.method(NotificationService, 'notifyAfterCommit', (transaction: any, eventType: string, payload: any) => {
      afterCommitCalls.push({ transaction, eventType, payload });
      dispatchOrder.push(`notify:${eventType}`);
    });

    await LeaveController.approve(
      { params: { id: '501' }, body: {}, user: { id: 91, employeeRecord: { id: 8 } } } as any,
      response(),
    );

    assert.deepEqual(dispatchOrder, ['leave:PENDING_APPROVAL', 'notify:LEAVE_APPROVED', 'notify:RELIEVER_ASSIGNED']);
    assert.deepEqual(
      afterCommitCalls.map(({ transaction, eventType, payload }) => ({ transaction, eventType, payload })),
      [
        {
          transaction: TX,
          eventType: 'LEAVE_APPROVED',
          payload: { leaveId: 501, requesterEmployeeId: 21, submittedAt: SUBMITTED_AT, actorUserId: 91 },
        },
        {
          transaction: TX,
          eventType: 'RELIEVER_ASSIGNED',
          payload: {
            leaveId: 501,
            relieverEmployeeId: 33,
            onLeaveEmployeeName: 'Ada Obi',
            startDate: leave.startDate,
            endDate: leave.endDate,
            actorUserId: 91,
          },
        },
      ],
    );
  });

  it('does not notify when the covering employee is not assigned', async () => {
    const leave = leaveRecord({ covering_employee_id: null });
    mock.method(
      LeaveBalanceService,
      'requireAvailable',
      async () => ({ usedDays: 0, remainingDays: 15, update: async () => {} }) as any,
    );
    mockTransaction();
    mockAfterCommit();
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Employee, 'findByPk', async () => ({ id: 21, supervisorId: 8, firstName: 'Ada', lastName: 'Obi' }) as any);
    mock.method(Leave, 'update', async () => [1] as any);
    mock.method(Employee, 'update', async () => [1] as any);

    await LeaveController.approve(
      { params: { id: '501' }, body: {}, user: { id: 91, employeeRecord: { id: 8 } } } as any,
      response(),
    );

    assert.deepEqual(
      afterCommitCalls.map((call) => call.eventType),
      ['LEAVE_APPROVED'],
    );
  });

  it('sends rejection after the pending leave update and suppresses stale decisions', async () => {
    const leave = leaveRecord({ covering_employee_id: null });
    mockTransaction();
    mockAfterCommit();
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Employee, 'findByPk', async () => ({ id: 21, supervisorId: 8 }) as any);
    mock.method(Leave, 'update', async (_values: unknown, options: any) => {
      assert.deepEqual(options.where, { id: 501, status: 'PENDING_APPROVAL' });
      return [1] as any;
    });

    await LeaveController.reject(
      { params: { id: '501' }, body: { comment: 'Rejected' }, user: { id: 91, employeeRecord: { id: 8 } } } as any,
      response(),
    );
    assert.deepEqual(
      afterCommitCalls.map((call) => call.eventType),
      ['LEAVE_REJECTED'],
    );

    afterCommitCalls.length = 0;
    mock.restoreAll();
    mockTransaction();
    mockAfterCommit();
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Employee, 'findByPk', async () => ({ id: 21, supervisorId: 8 }) as any);
    mock.method(Leave, 'update', async () => [0] as any);

    await assert.rejects(
      LeaveController.approve(
        { params: { id: '501' }, body: {}, user: { id: 91, employeeRecord: { id: 8 } } } as any,
        response(),
      ),
      { code: 409 },
    );
    assert.equal(afterCommitCalls.length, 0);
  });

  it('sends cancellation only after deletion succeeds', async () => {
    const leave = leaveRecord({ covering_employee_id: null });
    let deleted = false;
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Leave, 'destroy', async () => {
      deleted = true;
      return 1;
    });
    mock.method(NotificationService, 'notify', async (eventType: string, payload: any) => {
      assert.equal(deleted, true);
      assert.equal(eventType, 'LEAVE_CANCELLED');
      assert.deepEqual(payload, { leaveId: 501, requesterEmployeeId: 21, submittedAt: SUBMITTED_AT, actorUserId: 91 });
      return { eventType, status: 'delivered', deliveries: [] } as any;
    });

    await LeaveController.cancel({ params: { id: '501' }, user: { id: 91, employeeRecord: { id: 21 } } } as any, response());
  });

  it('rejects cancellation without authenticated user context before reading the request', async () => {
    let lookedUp = false;
    mock.method(Leave, 'findByPk', async () => {
      lookedUp = true;
      return null;
    });

    await assert.rejects(LeaveController.cancel({ params: { id: '501' } } as any, response()), {
      code: 401,
      message: 'User not authenticated',
    });
    assert.equal(lookedUp, false);
  });

  it('prevents an employee from cancelling another employee request', async () => {
    const leave = leaveRecord();
    let deleted = false;
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Leave, 'destroy', async () => {
      deleted = true;
      return 1;
    });

    await assert.rejects(
      LeaveController.cancel({ params: { id: '501' }, user: { id: 92, employeeRecord: { id: 22 } } } as any, response()),
      { code: 403, message: 'Only the employee or an authorized HR user can cancel this leave request' },
    );
    assert.equal(deleted, false);
  });

  it('does not treat supervisor or HR permissions as leave cancellation authority', async () => {
    const leave = leaveRecord();
    let deleted = false;
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Leave, 'destroy', async () => {
      deleted = true;
      return 1;
    });

    for (const user of [
      { id: 93, employeeRecord: { id: 8 }, permissions: ['LEAVE_APPROVE'] },
      { id: 94, employeeRecord: { id: 9 }, permissions: ['HR_ADMIN'] },
    ]) {
      await assert.rejects(LeaveController.cancel({ params: { id: '501' }, user } as any, response()), {
        code: 403,
      });
    }
    assert.equal(deleted, false);
  });

  it('preserves the approved-status restriction for an owned request', async () => {
    const leave = leaveRecord({ status: 'approved' });
    let deleted = false;
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Leave, 'destroy', async () => {
      deleted = true;
      return 1;
    });

    await assert.rejects(
      LeaveController.cancel({ params: { id: '501' }, user: { id: 91, employeeRecord: { id: 21 } } } as any, response()),
      { code: 400, message: 'Cannot cancel an approved leave request' },
    );
    assert.equal(deleted, false);
  });

  it('does not delete or notify when the request becomes ineligible concurrently', async () => {
    const leave = leaveRecord();
    let notified = false;
    mock.method(Leave, 'findByPk', async () => leave as any);
    mock.method(Leave, 'destroy', async () => 0);
    mock.method(NotificationService, 'notify', async () => {
      notified = true;
      return {} as any;
    });

    await assert.rejects(
      LeaveController.cancel({ params: { id: '501' }, user: { id: 91, employeeRecord: { id: 21 } } } as any, response()),
      { code: 409, message: 'Leave request is no longer eligible for cancellation' },
    );
    assert.equal(notified, false);
  });

  it('scopes the leave list to the employee and their direct reports', async () => {
    let where: any;
    mock.method(Employee, 'findAll', async () => [{ id: 31 }, { id: 32 }] as any);
    mock.method(Leave, 'findAndCountAll', async (options: any) => {
      where = options.include[0].where;
      return { count: 0, rows: [] } as any;
    });

    await LeaveController.getAll(
      { pagination: { page: 1, rows: 10 }, user: { id: 91, employeeRecord: { id: 21 } } } as any,
      response(),
    );

    assert.deepEqual(where[Op.or], [{ id: 21 }, { supervisorId: 21 }]);
  });

  it('prevents cross-employee leave history reads outside the reporting line', async () => {
    let leaveQueryRan = false;
    mock.method(Employee, 'findOne', async () => null);
    mock.method(Leave, 'findAndCountAll', async () => {
      leaveQueryRan = true;
      return { count: 0, rows: [] } as any;
    });

    await assert.rejects(
      LeaveController.getByEmployee(
        {
          params: { employeeId: '21' },
          pagination: { page: 1, rows: 10 },
          user: { id: 92, employeeRecord: { id: 22 } },
        } as any,
        response(),
      ),
      { code: 403 },
    );
    assert.equal(leaveQueryRan, false);
  });
});
