'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('exit_date_change_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      exit_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'exits', key: 'id' } },
      last_working_date: { type: Sequelize.DATEONLY, allowNull: false },
      original_last_working_date: { type: Sequelize.DATEONLY, allowNull: false },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      request_status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      reviewer_comment: { type: Sequelize.TEXT, allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('exit_date_change_requests', ['exit_id', 'request_status'], {
      name: 'exit_date_changes_exit_status_idx',
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('exit_date_change_requests');
  },
};
