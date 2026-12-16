'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('payroll_override_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      batch_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'payroll_batches', key: 'id' } },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      status: { type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'), allowNull: false },
      approver_note: { type: Sequelize.STRING(1000), allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('payroll_override_requests', ['batch_id', 'status']);
    await queryInterface.sequelize.query(
      "UPDATE payroll_batches SET status = 'APPROVED' WHERE status IN ('PENDING_OVERRIDE_APPROVAL', 'OVERRIDE_APPROVED')",
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable('payroll_override_requests');
  },
};
