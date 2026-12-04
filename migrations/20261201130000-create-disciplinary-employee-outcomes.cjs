module.exports = {
  async up(queryInterface, Sequelize) {
    if (await queryInterface.tableExists('disciplinary_employee_outcomes')) return;
    await queryInterface.createTable(
      'disciplinary_employee_outcomes',
      {
        id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
        company_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'companies', key: 'id' } },
        case_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'disciplinary_cases', key: 'id' } },
        report_version_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'disciplinary_dc_report_versions', key: 'id' },
        },
        decision_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'disciplinary_dc_decisions', key: 'id' } },
        employee_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'employees', key: 'id' } },
        case_reference: { type: Sequelize.STRING(40), allowNull: false },
        misconduct_category: { type: Sequelize.STRING(150), allowNull: true },
        finding_outcome: { type: Sequelize.STRING(50), allowNull: false },
        decision_name: { type: Sequelize.STRING(150), allowNull: true },
        decision_description: { type: Sequelize.TEXT, allowNull: true },
        custom_others_description: { type: Sequelize.TEXT, allowNull: true },
        additional_information: { type: Sequelize.TEXT, allowNull: true },
        outcome_type: { type: Sequelize.STRING(30), allowNull: false },
        approval_date: { type: Sequelize.DATE, allowNull: false },
        approved_by_user_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
        effective_date: { type: Sequelize.DATEONLY, allowNull: true },
        implementation_status: { type: Sequelize.STRING(50), allowNull: false, defaultValue: 'NOT_APPLICABLE' },
        approved_report_reference: { type: Sequelize.STRING(100), allowNull: false },
        created_by: { type: Sequelize.INTEGER, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        updated_by: { type: Sequelize.INTEGER, allowNull: true },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
        record_version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      },
      { charset: 'utf8mb4', collate: 'utf8mb4_general_ci' },
    );
    await queryInterface.addIndex('disciplinary_employee_outcomes', ['case_id', 'report_version_id', 'decision_name'], {
      name: 'disciplinary_outcome_idempotency_unique',
      unique: true,
    });
    await queryInterface.addIndex('disciplinary_employee_outcomes', ['company_id', 'employee_id', 'approval_date'], {
      name: 'disciplinary_outcome_employee_history_idx',
    });
    await queryInterface.addIndex('disciplinary_employee_outcomes', ['company_id', 'outcome_type', 'implementation_status'], {
      name: 'disciplinary_outcome_reporting_idx',
    });
  },
  async down(queryInterface) {
    if (await queryInterface.tableExists('disciplinary_employee_outcomes'))
      await queryInterface.dropTable('disciplinary_employee_outcomes');
  },
};
