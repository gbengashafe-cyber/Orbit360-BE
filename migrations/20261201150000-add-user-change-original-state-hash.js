'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('user_change_requests', 'original_state_hash', {
      type: Sequelize.STRING(64),
      allowNull: true,
      defaultValue: null,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('user_change_requests', 'original_state_hash');
  },
};
