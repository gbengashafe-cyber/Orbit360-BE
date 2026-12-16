'use strict';

const UPPERCASE_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'CLOSED', 'ON_HOLD', 'REJECTED'];
const LOWERCASE_STATUSES = ['draft', 'pending_approval', 'active', 'closed', 'on_hold', 'rejected'];

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.changeColumn(
        'job_postings',
        'status',
        { type: Sequelize.ENUM(...UPPERCASE_STATUSES), allowNull: true, defaultValue: 'DRAFT' },
        { transaction },
      );
      await queryInterface.sequelize.query('UPDATE job_postings SET status = UPPER(status) WHERE status IS NOT NULL;', {
        transaction,
      });
      await queryInterface.changeColumn(
        'job_postings',
        'status',
        { type: Sequelize.ENUM(...UPPERCASE_STATUSES), allowNull: true, defaultValue: 'DRAFT' },
        { transaction },
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.changeColumn(
        'job_postings',
        'status',
        { type: Sequelize.ENUM(...LOWERCASE_STATUSES), allowNull: true, defaultValue: 'draft' },
        { transaction },
      );
      await queryInterface.sequelize.query('UPDATE job_postings SET status = LOWER(status) WHERE status IS NOT NULL;', {
        transaction,
      });
      await queryInterface.changeColumn(
        'job_postings',
        'status',
        { type: Sequelize.ENUM(...LOWERCASE_STATUSES), allowNull: true, defaultValue: 'draft' },
        { transaction },
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
