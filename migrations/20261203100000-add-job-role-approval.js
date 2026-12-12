'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('job_roles', 'is_active', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true });
    await queryInterface.createTable('job_role_change_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      job_role_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'job_roles', key: 'id' } },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      action_type: { type: Sequelize.ENUM('CREATE', 'UPDATE'), allowNull: false },
      request_status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      title: { type: Sequelize.STRING(100), allowNull: false },
      description: { type: Sequelize.STRING(100), allowNull: true },
      department_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'departments', key: 'id' } },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false },
      permissions: { type: Sequelize.JSON, allowNull: false },
      original_state_hash: { type: Sequelize.STRING(64), allowNull: true },
      reviewer_comment: { type: Sequelize.TEXT, allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('job_role_change_requests', ['job_role_id', 'request_status']);
    await queryInterface.addIndex('job_role_change_requests', ['department_id', 'title', 'request_status']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('job_role_change_requests');
    await queryInterface.removeColumn('job_roles', 'is_active');
  },
};
