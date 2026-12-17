'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('employee_change_requests', 'status', {
      type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'STALE'),
      defaultValue: 'PENDING_APPROVAL',
    });
    await queryInterface.createTable('employee_suspensions', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      employee_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'employees', key: 'id' } },
      company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
      start_date: { type: Sequelize.DATEONLY, allowNull: false },
      end_date: { type: Sequelize.DATEONLY, allowNull: true },
      pay_percentage: { type: Sequelize.INTEGER, allowNull: false },
      created_request_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'employee_change_requests', key: 'id' },
      },
      ended_request_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'employee_change_requests', key: 'id' },
      },
      status_applied_at: { type: Sequelize.DATE, allowNull: true },
      status: { type: Sequelize.ENUM('ACTIVE', 'CLOSED', 'CANCELLED'), allowNull: false, defaultValue: 'ACTIVE' },
      version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('employee_suspensions', ['employee_id', 'start_date']);
    await queryInterface.addIndex('employee_suspensions', ['status_applied_at', 'start_date']);
    await queryInterface.createTable('employee_suspension_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      request_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        unique: true,
        references: { model: 'employee_change_requests', key: 'id' },
      },
      company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
      suspension_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'employee_suspensions', key: 'id' } },
      start_date: { type: Sequelize.DATEONLY, allowNull: false },
      end_date: { type: Sequelize.DATEONLY, allowNull: true },
      pay_percentage: { type: Sequelize.INTEGER, allowNull: false },
      request_type: { type: Sequelize.ENUM('CREATE', 'AMEND', 'LIFT', 'CANCEL'), allowNull: false },
      status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'STALE'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      base_version: { type: Sequelize.INTEGER, allowNull: true },
      paid_periods: { type: Sequelize.JSON, allowNull: true },
    });
    await queryInterface.sequelize.query(
      "ALTER TABLE employee_suspension_requests ADD COLUMN pending_slot TINYINT GENERATED ALWAYS AS (IF(status = 'PENDING_APPROVAL', 1, NULL)) STORED",
    );
    await queryInterface.addIndex('employee_suspension_requests', ['suspension_id', 'pending_slot'], {
      unique: true,
      name: 'employee_suspension_one_pending',
    });
  },
  async down(queryInterface) {
    const [suspensions] = await queryInterface.sequelize.query('SELECT id FROM employee_suspensions LIMIT 1');
    const [requests] = await queryInterface.sequelize.query('SELECT id FROM employee_suspension_requests LIMIT 1');
    if (suspensions.length || requests.length) {
      throw new Error('Cannot discard suspension history.');
    }
    await queryInterface.dropTable('employee_suspension_requests');
    await queryInterface.dropTable('employee_suspensions');
    await queryInterface.changeColumn('employee_change_requests', 'status', {
      type: require('sequelize').ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      defaultValue: 'PENDING_APPROVAL',
    });
  },
};
