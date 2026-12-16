# Payroll replacement storage migration

Pause payroll generation, approval and rejection, and staff-movement payroll changes while applying this migration and deploying the matching application version. The migration changes multiple tables and backfills repayment links; MySQL schema changes cannot be treated as one atomic transaction with writes from an older application version.

The migration preserves existing payroll and repayment rows and removes their `payment_date` and `pay_period` values. For newly generated repayments the date held the first day of the pay period, not the actual payment date. It links a repayment to its payroll batch when the employee, period and any recorded company identify a safe match; linked repayments use the batch's period.

Individual payroll lines use their batch's period and status. Their old payment date is removed; the payment confirmation flow will record a payment date on the batch. The migration stops before changing the schema if a payroll line has no matching batch or its period differs from the batch.

Linked repayments are effective when their batch is approved or paid. Pending and rejected batches' linked repayments are not effective. Approval changes the batch and payroll records in one transaction, so linked repayments become effective with the batch. Unlinked legacy repayments remain effective until reconciled.

Repayments without a reliable match retain their existing financial values and remain current. Their `batch_id` is empty. This includes duplicate loan-period repayments, repayments left by rejected payrolls and records with no company where a rejected or cancelled batch in the same period makes the match ambiguous.

An authorised operator can identify records requiring review with:

```sql
SELECT id, employee_id, loan_id, company_id, amount
FROM loan_payments
WHERE batch_id IS NULL;
```

Verify the employee, company, period and original batch using the available business records before associating a repayment with a batch. Unlinked rows no longer retain their period, so reconciliation may require external records.

Unlinked repayment rows require reconciliation. The updated payroll service explicitly supplies the batch for newly generated repayments.

Payroll generation is blocked when a repayment for an affected loan is unlinked, because its period cannot be determined. Replacement generation must also avoid switching a duplicate current repayment; that flow remains unavailable until the replacement approval flow is complete.

The migration cannot restore removed repayment dates or periods. Rollback is therefore blocked while any repayment rows exist; it also checks for historical payroll distinctions and conflicts with the original uniqueness constraints before changing the schema. If rollback is possible, payroll line periods and statuses are restored from their batches, but old payroll line payment dates are not restored.
