'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('departments', 'is_active', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true });
    await queryInterface.createTable('department_change_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      department_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'departments', key: 'id' } },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      action_type: { type: Sequelize.ENUM('CREATE', 'UPDATE'), allowNull: false },
      request_status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      name: { type: Sequelize.STRING(100), allowNull: false },
      description: { type: Sequelize.STRING(100), allowNull: true },
      company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false },
      original_state_hash: { type: Sequelize.STRING(64), allowNull: true },
      reviewer_comment: { type: Sequelize.TEXT, allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('department_change_requests', ['department_id', 'request_status']);
    await queryInterface.addIndex('department_change_requests', ['company_id', 'name', 'request_status']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('department_change_requests');
    await queryInterface.removeColumn('departments', 'is_active');
  },
};
