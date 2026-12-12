'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('leaves', 'reviewer_comment', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('job_postings', 'reviewer_comment', { type: Sequelize.TEXT, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('job_postings', 'reviewer_comment');
    await queryInterface.removeColumn('leaves', 'reviewer_comment');
  },
};
