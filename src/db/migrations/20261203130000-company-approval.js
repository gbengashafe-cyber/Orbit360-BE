'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('companies', 'is_active', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true });
    await queryInterface.createTable('company_change_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      company_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'companies', key: 'id' } },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      action_type: { type: Sequelize.ENUM('CREATE', 'UPDATE'), allowNull: false },
      request_status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      name: { type: Sequelize.STRING(100), allowNull: false },
      pending_name: { type: Sequelize.STRING(100), allowNull: true, unique: true },
      description: { type: Sequelize.STRING(100), allowNull: true },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false },
      original_state_hash: { type: Sequelize.STRING(64), allowNull: true },
      reviewer_comment: { type: Sequelize.TEXT, allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('company_change_requests', ['company_id', 'request_status']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('company_change_requests');
    await queryInterface.removeColumn('companies', 'is_active');
  },
};
