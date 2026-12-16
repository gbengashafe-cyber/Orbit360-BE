'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('employee_assignment_history', 'payroll_start_period', {
      type: Sequelize.STRING(7),
      allowNull: true,
    });
    await queryInterface.sequelize.query(`UPDATE employee_assignment_history h
      JOIN sm_resumptions r ON h.source = 'STAFF_MOVEMENT' AND h.source_id = r.request_id
      SET h.payroll_start_period = r.payroll_period
      WHERE h.previous_company_id <> h.new_company_id AND r.payroll_period IS NOT NULL`);
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('employee_assignment_history', 'payroll_start_period');
  },
};
