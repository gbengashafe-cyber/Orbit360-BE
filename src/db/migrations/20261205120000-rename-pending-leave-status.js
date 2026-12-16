'use strict';

async function renameStatus(queryInterface, Sequelize, from, to) {
  await queryInterface.changeColumn('leaves', 'status', {
    type: Sequelize.ENUM(from, to, 'approved', 'rejected'),
    defaultValue: from,
  });
  await queryInterface.bulkUpdate('leaves', { status: to }, { status: from });
  await queryInterface.changeColumn('leaves', 'status', {
    type: Sequelize.ENUM(to, 'approved', 'rejected'),
    defaultValue: to,
  });
}

module.exports = {
  async up(queryInterface, Sequelize) {
    await renameStatus(queryInterface, Sequelize, 'pending', 'PENDING_APPROVAL');
  },
  async down(queryInterface, Sequelize) {
    await renameStatus(queryInterface, Sequelize, 'PENDING_APPROVAL', 'pending');
  },
};
