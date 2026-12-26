import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../../../utils/api-error';
import { ExitAccessService } from '../exit-access.service';
import { ExitDecisionService } from '../exit-decision.service';

const OWNER = 17;
const actor = (employeeId: number, ...permissions: string[]) => ({ id: 9, permissions, employeeRecord: { id: employeeId } });
const inScope = new ExitAccessService(async () => ({}) as any);
const outOfScope = new ExitAccessService(async () => {
  throw ApiError.forbidden('Employee is outside your HR organizational assignment');
});
const withStatus = (code: number) => (error: any) => error.code === code;
const exit = (status = 'submitted', finalApprovalStatus = 'pending') =>
  ({ id: 'exit', employeeId: OWNER, status, finalApprovalStatus }) as any;

describe('Exit request access', () => {
  it('lets the owner and in-scope HR read, and nobody else', async () => {
    assert.equal(await outOfScope.assertCanRead(actor(OWNER), String(OWNER)), OWNER);
    for (const permission of ['MANAGE_EXITS', 'APPROVE_EXITS']) {
      assert.equal(await inScope.assertCanRead(actor(2, permission), OWNER), OWNER);
      await assert.rejects(outOfScope.assertCanRead(actor(2, permission), OWNER), withStatus(403));
    }
    await assert.rejects(inScope.assertCanRead(actor(2, 'MANAGE_EMPLOYEES'), OWNER), withStatus(403));
    await assert.rejects(inScope.assertCanRead(undefined, OWNER), withStatus(403));
    await assert.rejects(inScope.assertCanRead(actor(OWNER), '17abc'));
  });

  it('accepts new requests only from the employee, undecided', () => {
    inScope.assertCanCreate(actor(OWNER), { employeeId: OWNER, status: 'submitted' });
    assert.throws(() => inScope.assertCanCreate(actor(2, 'MANAGE_EXITS'), { employeeId: OWNER }), withStatus(403));
    for (const extra of [{ status: 'approved' }, { finalApprovalStatus: 'approved' }, { hrClearance: true }]) {
      assert.throws(() => inScope.assertCanCreate(actor(OWNER), { employeeId: OWNER, ...extra }), withStatus(400));
    }
  });

  it('stops HR staff processing their own or an out-of-scope request', async () => {
    await inScope.assertCanProcess(actor(2), OWNER);
    await assert.rejects(inScope.assertCanProcess(actor(OWNER), OWNER), withStatus(403));
    await assert.rejects(outOfScope.assertCanProcess(actor(2), OWNER), withStatus(403));
  });

  it('keeps decisions, ownership and closed requests out of the update endpoint', () => {
    inScope.assertValidUpdate(exit(), { hrClearance: true, status: 'under_review' });
    inScope.assertValidUpdate(exit('approved', 'approved'), { status: 'completed' });
    for (const body of [
      { status: 'approved' },
      { status: 'rejected ' },
      { status: 4 },
      { employeeId: 2 },
      { finalComments: 'x' },
    ]) {
      assert.throws(() => inScope.assertValidUpdate(exit(), body), withStatus(400));
    }
    for (const [status, body] of [
      ['submitted', { status: 'completed' }],
      ['approved', { status: 'under_review' }],
      ['rejected', { status: 'submitted' }],
      ['completed', { hrClearance: true }],
    ] as const) {
      assert.throws(() => inScope.assertValidUpdate(exit(status), body), withStatus(409));
    }
  });

  it('requires review before approval, and decides each stage once', async () => {
    const decide = (row: any, step: 'review' | 'decide') => {
      const model = { findByPk: async () => row, update: async () => [1] } as any;
      const service = new ExitDecisionService(model, {} as any, {} as any, { info: () => undefined } as any);
      return service[step]({ id: 'exit', action: 'approved', comment: null, checkerId: 9 });
    };
    await decide(exit(), 'review');
    await decide(exit('submitted', 'cleared'), 'decide');
    for (const [row, step] of [
      [exit(), 'decide'],
      [exit('submitted', 'cleared'), 'review'],
      [exit('approved', 'approved'), 'review'],
      [exit('rejected', 'rejected'), 'decide'],
      [exit('withdrawn', 'cleared'), 'decide'],
    ] as const) {
      await assert.rejects(decide(row, step), withStatus(409));
    }
  });
});
