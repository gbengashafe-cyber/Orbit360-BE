'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('loans', 'disbursement_date', { type: Sequelize.DATEONLY, allowNull: true });
    await queryInterface.addColumn('loans', 'payoff_date', { type: Sequelize.DATEONLY, allowNull: true });
    await queryInterface.createTable('loan_event_requests', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      loan_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'loans', key: 'id' } },
      event_type: { type: Sequelize.ENUM('DISBURSEMENT', 'PAYOFF'), allowNull: false },
      effective_date: { type: Sequelize.DATEONLY, allowNull: false },
      status: {
        type: Sequelize.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      requested_by: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' } },
      reviewer_comment: { type: Sequelize.STRING(300), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('loan_event_requests', ['loan_id', 'status']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('loan_event_requests');
    await queryInterface.removeColumn('loans', 'payoff_date');
    await queryInterface.removeColumn('loans', 'disbursement_date');
  },
};
