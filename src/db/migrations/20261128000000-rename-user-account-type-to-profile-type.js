'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.renameColumn('users', 'account_type', 'profile_type');
  },

  async down(queryInterface) {
    await queryInterface.renameColumn('users', 'profile_type', 'account_type');
  },
};
