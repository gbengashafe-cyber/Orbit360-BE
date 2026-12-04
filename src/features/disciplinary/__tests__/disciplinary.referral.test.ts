import assert from 'node:assert/strict';
import test from 'node:test';
import { Transaction } from 'sequelize';
import { DisciplinaryService } from '../disciplinary.service';

const classify = (decisions: unknown[], findings: unknown[] = []) =>
  DisciplinaryService.createApprovedOutcomes(
    {} as Transaction,
    {},
    { snapshot_json: { decisions, findings } },
    { id: 1, email: 'hr@example.invalid' },
  );

test('approved referral reopens investigation without writing employee history', async () => {
  assert.equal(await classify([{ decisionName: 'Further Investigation' }]), 'UNDER_INVESTIGATION');
});

test('ambiguous referrals and sanctions without a matching finding are rejected', async () => {
  await assert.rejects(classify([{ decisionName: 'Further Investigation' }, { decisionName: 'Warning' }]));
  await assert.rejects(classify([{ decisionName: 'Warning', allegationId: 1 }], [{ outcome: 'Substantiated', allegationId: 2 }]));
  await assert.rejects(classify([]));
});
