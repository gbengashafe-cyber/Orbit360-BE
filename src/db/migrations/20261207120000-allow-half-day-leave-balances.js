'use strict';

const columns = ['total_days', 'used_days', 'remaining_days'];

module.exports = {
  async up(queryInterface, Sequelize) {
    for (const column of columns) {
      await queryInterface.changeColumn('leave_balances', column, {
        type: Sequelize.DECIMAL(10, 1),
        allowNull: false,
        defaultValue: 0,
      });
    }
  },

  async down(queryInterface, Sequelize) {
    const [rows] = await queryInterface.sequelize.query(
      'SELECT id FROM leave_balances WHERE total_days <> FLOOR(total_days) OR used_days <> FLOOR(used_days) OR remaining_days <> FLOOR(remaining_days) LIMIT 1',
    );
    if (rows.length) {
      throw new Error('Cannot revert leave balances while fractional values exist');
    }
    for (const column of columns) {
      await queryInterface.changeColumn('leave_balances', column, {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      });
    }
  },
};
