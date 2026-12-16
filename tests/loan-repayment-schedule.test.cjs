'use strict';
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LoanService } = require('../src/features/loans/loan-service');

test('a twelve-month loan disbursed in October is deducted from November through October', () => {
  const loan = { status: 'ACTIVE', startDate: '2026-10-01', disbursementDate: '2026-10-15', payoffDate: null, tenureMonths: 12, principalAmount: 1200, interestRate: 0 };
  assert.equal(LoanService.scheduledInstalment(loan, '2026-10'), null);
  assert.equal(LoanService.scheduledInstalment(loan, '2026-11'), 100);
  assert.equal(LoanService.scheduledInstalment(loan, '2027-10'), 100);
  assert.equal(LoanService.scheduledInstalment(loan, '2027-11'), null);
});

test('the later agreed repayment start takes precedence', () => {
  const loan = { status: 'ACTIVE', startDate: '2027-01-15', disbursementDate: '2026-10-15', payoffDate: null, tenureMonths: 2, principalAmount: 200, interestRate: 0 };
  assert.equal(LoanService.scheduledInstalment(loan, '2026-12'), null);
  assert.equal(LoanService.scheduledInstalment(loan, '2027-01'), 100);
  assert.equal(LoanService.scheduledInstalment(loan, '2027-02'), 100);
  assert.equal(LoanService.scheduledInstalment(loan, '2027-03'), null);
});

test('a later payoff preserves earlier instalments but excludes the payoff month', () => {
  const loan = { status: 'PAID_OFF', startDate: '2026-11-01', disbursementDate: '2026-10-15', payoffDate: '2027-02-15', tenureMonths: 12, principalAmount: 1200, interestRate: 0 };
  assert.equal(LoanService.scheduledInstalment(loan, '2027-01'), 100);
  assert.equal(LoanService.scheduledInstalment(loan, '2027-02'), null);
});

test('a missing payoff date blocks payroll only when the loan could be due', () => {
  const loan = { status: 'PAID_OFF', startDate: '2026-11-01', disbursementDate: '2026-10-15', payoffDate: null, tenureMonths: 12, principalAmount: 1200, interestRate: 0 };
  assert.equal(LoanService.scheduledInstalment(loan, '2026-10'), null);
  assert.throws(() => LoanService.scheduledInstalment(loan, '2026-11'), /payoff date/);
});
