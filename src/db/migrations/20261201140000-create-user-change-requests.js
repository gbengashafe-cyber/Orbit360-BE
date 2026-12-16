'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('user_change_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      request_status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      first_name: { type: Sequelize.STRING(50), allowNull: false },
      last_name: { type: Sequelize.STRING(50), allowNull: false },
      email: { type: Sequelize.STRING(100), allowNull: false },
      profile_image: { type: Sequelize.STRING, allowNull: true },
      employee_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'employees', key: 'id' } },
      profile_type: { type: Sequelize.ENUM('ADMIN', 'EMPLOYEE'), allowNull: false },
      permission_set: { type: Sequelize.ENUM('USER_ADMIN', 'AUDIT'), allowNull: true },
      status: { type: Sequelize.ENUM('ACTIVE', 'INACTIVE', 'LOCKED', 'PENDING_APPROVAL'), allowNull: false },
      reviewer_comment: { type: Sequelize.TEXT, allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('user_change_requests', ['user_id', 'request_status']);
    await queryInterface.addIndex('user_change_requests', ['requested_by']);
    await queryInterface.addIndex('user_change_requests', ['reviewed_by']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('user_change_requests');
  },
};
