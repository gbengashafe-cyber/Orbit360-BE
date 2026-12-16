'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.removeColumn('users', 'google_id');
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'google_id', {
      type: Sequelize.STRING,
      allowNull: true,
      unique: 'googleId',
    });
  },
};
