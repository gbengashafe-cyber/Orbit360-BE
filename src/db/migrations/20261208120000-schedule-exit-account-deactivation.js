'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('exits', 'account_deactivation_due_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('exits', 'account_deactivated_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addIndex('exits', ['account_deactivation_due_at', 'account_deactivated_at'], {
      name: 'exits_account_deactivation_due_idx',
    });
  },
  async down(queryInterface) {
    await queryInterface.removeIndex('exits', 'exits_account_deactivation_due_idx');
    await queryInterface.removeColumn('exits', 'account_deactivated_at');
    await queryInterface.removeColumn('exits', 'account_deactivation_due_at');
  },
};
