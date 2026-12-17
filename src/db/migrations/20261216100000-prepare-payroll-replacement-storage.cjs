'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const [duplicateEmployees] = await queryInterface.sequelize.query(
      'SELECT employee_id, batch_id FROM payrolls GROUP BY employee_id, batch_id HAVING COUNT(*) > 1 LIMIT 1',
    );
    if (duplicateEmployees.length) {
      throw new Error('Cannot prepare payroll replacement storage: a batch contains duplicate employee records.');
    }
    const [unmatchedPayrolls] = await queryInterface.sequelize.query(
      'SELECT p.id FROM payrolls p LEFT JOIN payroll_batches pb ON pb.batch_id = p.batch_id WHERE pb.id IS NULL OR NOT (p.pay_period <=> pb.pay_period) LIMIT 1',
    );
    if (unmatchedPayrolls.length) {
      throw new Error('Cannot derive payroll periods from batches until unmatched payroll records are corrected.');
    }
    await queryInterface.changeColumn('payroll_batches', 'status', {
      type: Sequelize.ENUM(
        'PENDING_APPROVAL',
        'APPROVED',
        'REJECTED',
        'CANCELLED',
        'PENDING_OVERRIDE_APPROVAL',
        'OVERRIDE_APPROVED',
        'SUPERSEDED',
        'PAID',
      ),
      allowNull: true,
      defaultValue: 'PENDING_APPROVAL',
    });
    await queryInterface.addColumn('payroll_batches', 'supersedes_batch_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addConstraint('payroll_batches', {
      fields: ['supersedes_batch_id'],
      type: 'foreign key',
      name: 'payroll_batches_supersedes_fk',
      references: { table: 'payroll_batches', field: 'id' },
      onUpdate: 'RESTRICT',
      onDelete: 'RESTRICT',
    });
    await queryInterface.addColumn('loan_payments', 'batch_id', { type: Sequelize.STRING(50), allowNull: true });
    await queryInterface.sequelize
      .query(`UPDATE loan_payments lp JOIN payrolls p ON p.employee_id = lp.employee_id AND p.pay_period = lp.pay_period
      JOIN payroll_batches pb ON pb.batch_id = p.batch_id
      SET lp.batch_id = p.batch_id, lp.company_id = COALESCE(lp.company_id, p.company_id)
      WHERE (pb.company_id <=> p.company_id) AND pb.pay_period = p.pay_period
        AND (lp.company_id IS NULL OR lp.company_id <=> p.company_id)
        AND NOT EXISTS (SELECT 1 FROM (SELECT loan_id, pay_period FROM loan_payments GROUP BY loan_id, pay_period HAVING COUNT(*) > 1) duplicates
          WHERE duplicates.loan_id = lp.loan_id AND duplicates.pay_period = lp.pay_period)
        AND NOT (lp.company_id IS NULL AND EXISTS (SELECT 1 FROM payroll_batches other WHERE other.pay_period = lp.pay_period
          AND other.status IN ('REJECTED', 'CANCELLED') AND other.batch_id <> p.batch_id))`);
    await queryInterface.sequelize.query(
      "ALTER TABLE payroll_batches ADD COLUMN current_slot TINYINT GENERATED ALWAYS AS (IF(status IN ('APPROVED', 'PAID') OR (status = 'PENDING_APPROVAL' AND supersedes_batch_id IS NULL), 1, NULL)) STORED",
    );
    await queryInterface.sequelize.query(
      "ALTER TABLE payroll_batches ADD COLUMN pending_replacement_slot TINYINT GENERATED ALWAYS AS (IF(status = 'PENDING_APPROVAL' AND supersedes_batch_id IS NOT NULL, 1, NULL)) STORED",
    );
    await queryInterface.addIndex('payrolls', ['employee_id', 'batch_id'], {
      unique: true,
      name: 'payroll_employee_batch_unique',
    });
    await queryInterface.addIndex('payroll_batches', ['pay_period', 'company_id', 'current_slot'], {
      unique: true,
      name: 'payroll_current_company_period_unique',
    });
    await queryInterface.addIndex('payroll_batches', ['pay_period', 'company_id', 'pending_replacement_slot'], {
      unique: true,
      name: 'payroll_pending_replacement_unique',
    });
    await queryInterface.removeIndex('payrolls', 'unique_employee_pay_period');
    await queryInterface.removeIndex('payroll_batches', 'company_pay_period_idx');
    await queryInterface.addIndex('loan_payments', ['batch_id'], { name: 'loan_payments_batch_idx' });
    await queryInterface.addConstraint('loan_payments', {
      fields: ['batch_id'],
      type: 'foreign key',
      name: 'loan_payments_batch_fk',
      references: { table: 'payroll_batches', field: 'batch_id' },
      onUpdate: 'RESTRICT',
      onDelete: 'RESTRICT',
    });
    await queryInterface.removeColumn('loan_payments', 'payment_date');
    await queryInterface.removeColumn('loan_payments', 'pay_period');
    await queryInterface.removeColumn('payrolls', 'payment_date');
    await queryInterface.removeColumn('payrolls', 'status');
    await queryInterface.removeColumn('payrolls', 'pay_period');
  },
  async down(queryInterface) {
    const [payments] = await queryInterface.sequelize.query('SELECT id FROM loan_payments LIMIT 1');
    if (payments.length) {
      throw new Error('Cannot roll back replacement storage: removed repayment dates cannot be restored.');
    }
    const [rejectedLines] = await queryInterface.sequelize.query(
      "SELECT p.id FROM payrolls p JOIN payroll_batches pb ON pb.batch_id = p.batch_id WHERE pb.status NOT IN ('PENDING_APPROVAL', 'APPROVED') LIMIT 1",
    );
    if (rejectedLines.length) {
      throw new Error('Cannot roll back replacement storage while rejected payroll history exists.');
    }
    const [historical] = await queryInterface.sequelize.query(
      "SELECT id FROM payroll_batches WHERE status IN ('SUPERSEDED', 'PAID') OR supersedes_batch_id IS NOT NULL LIMIT 1",
    );
    if (historical.length) {
      throw new Error('Cannot roll back replacement storage while historical records exist.');
    }
    const [batches] = await queryInterface.sequelize.query(
      'SELECT company_id, pay_period FROM payroll_batches GROUP BY company_id, pay_period HAVING COUNT(*) > 1 LIMIT 1',
    );
    const [payrolls] = await queryInterface.sequelize.query(
      'SELECT p.employee_id, pb.pay_period FROM payrolls p JOIN payroll_batches pb ON pb.batch_id = p.batch_id GROUP BY p.employee_id, pb.pay_period HAVING COUNT(*) > 1 LIMIT 1',
    );
    if (batches.length || payrolls.length) {
      throw new Error('Cannot roll back replacement storage while multiple payroll versions exist.');
    }
    await queryInterface.addColumn('payrolls', 'pay_period', { type: require('sequelize').STRING(7), allowNull: true });
    await queryInterface.addColumn('payrolls', 'status', {
      type: require('sequelize').ENUM('PENDING_APPROVAL', 'APPROVED'),
      allowNull: true,
      defaultValue: 'PENDING_APPROVAL',
    });
    await queryInterface.addColumn('payrolls', 'payment_date', { type: require('sequelize').DATEONLY, allowNull: true });
    await queryInterface.sequelize.query(
      'UPDATE payrolls p JOIN payroll_batches pb ON pb.batch_id = p.batch_id SET p.pay_period = pb.pay_period, p.status = pb.status',
    );
    await queryInterface.changeColumn('payrolls', 'pay_period', { type: require('sequelize').STRING(7), allowNull: false });
    await queryInterface.addIndex('payroll_batches', ['pay_period', 'company_id'], {
      unique: true,
      name: 'company_pay_period_idx',
    });
    await queryInterface.addIndex('payrolls', ['employee_id', 'pay_period'], {
      unique: true,
      name: 'unique_employee_pay_period',
    });
    await queryInterface.removeIndex('payrolls', 'payroll_employee_batch_unique');
    await queryInterface.removeIndex('payroll_batches', 'payroll_current_company_period_unique');
    await queryInterface.removeIndex('payroll_batches', 'payroll_pending_replacement_unique');
    await queryInterface.removeConstraint('loan_payments', 'loan_payments_batch_fk');
    await queryInterface.removeIndex('loan_payments', 'loan_payments_batch_idx');
    await queryInterface.removeColumn('payroll_batches', 'current_slot');
    await queryInterface.removeColumn('payroll_batches', 'pending_replacement_slot');
    await queryInterface.removeConstraint('payroll_batches', 'payroll_batches_supersedes_fk');
    await queryInterface.removeColumn('payroll_batches', 'supersedes_batch_id');
    await queryInterface.changeColumn('payroll_batches', 'status', {
      type: require('sequelize').ENUM(
        'PENDING_APPROVAL',
        'APPROVED',
        'REJECTED',
        'CANCELLED',
        'PENDING_OVERRIDE_APPROVAL',
        'OVERRIDE_APPROVED',
      ),
      allowNull: true,
      defaultValue: 'PENDING_APPROVAL',
    });
    await queryInterface.removeColumn('loan_payments', 'batch_id');
    await queryInterface.addColumn('loan_payments', 'payment_date', { type: require('sequelize').DATEONLY, allowNull: false });
    await queryInterface.addColumn('loan_payments', 'pay_period', { type: require('sequelize').STRING(7), allowNull: false });
  },
};
