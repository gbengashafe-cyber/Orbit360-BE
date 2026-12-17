'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('users', 'password', { type: Sequelize.STRING, allowNull: true });
  },

  async down(queryInterface, Sequelize) {
    const [rows] = await queryInterface.sequelize.query('SELECT COUNT(*) AS total FROM users WHERE password IS NULL');
    if (Number(rows[0].total) > 0) {
      throw new Error('Cannot make passwords required while accounts have no local password');
    }
    await queryInterface.changeColumn('users', 'password', { type: Sequelize.STRING, allowNull: false });
  },
};
