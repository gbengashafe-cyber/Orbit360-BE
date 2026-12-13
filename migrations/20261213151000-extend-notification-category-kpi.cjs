/* global module */
'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('notifications');
    if (columns.category) {
      await queryInterface.changeColumn('notifications', 'category', {
        type: Sequelize.ENUM('LEAVE', 'LOAN', 'TRAINING', 'RELIEVER', 'COMPLAINT', 'GENERAL', 'EXIT', 'EMPLOYEE_MANAGEMENT', 'RECRUITMENT', 'PAYROLL', 'DOCUMENTS', 'ONBOARDING', 'DISCIPLINARY', 'KPI'),
        allowNull: false,
      });
    }
  },
  async down(queryInterface, Sequelize) {
    const [rows] = await queryInterface.sequelize.query("SELECT COUNT(*) AS count FROM notifications WHERE category = 'KPI'");
    if (Number(rows[0]?.count) > 0) throw new Error('Cannot remove KPI notification category while KPI notifications exist.');
    await queryInterface.changeColumn('notifications', 'category', {
      type: Sequelize.ENUM('LEAVE', 'LOAN', 'TRAINING', 'RELIEVER', 'COMPLAINT', 'GENERAL', 'EXIT', 'EMPLOYEE_MANAGEMENT', 'RECRUITMENT', 'PAYROLL', 'DOCUMENTS', 'ONBOARDING', 'DISCIPLINARY'),
      allowNull: false,
    });
  },
};
