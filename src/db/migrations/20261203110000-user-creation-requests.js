'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('user_change_requests', 'user_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('user_change_requests', 'action_type', {
      type: Sequelize.ENUM('CREATE', 'UPDATE'),
      allowNull: false,
      defaultValue: 'UPDATE',
    });
    await queryInterface.addColumn('user_change_requests', 'pending_email', {
      type: Sequelize.STRING(100),
      allowNull: true,
      unique: true,
    });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('user_change_requests', 'pending_email');
    await queryInterface.removeColumn('user_change_requests', 'action_type');
    await queryInterface.changeColumn('user_change_requests', 'user_id', {
      type: require('sequelize').INTEGER,
      allowNull: false,
    });
  },
};
