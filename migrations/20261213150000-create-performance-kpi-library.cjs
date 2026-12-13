/* global module */
'use strict';

const DEFINITION = 'performance_kpi_definitions';
const VERSION = 'performance_kpi_versions';
const HISTORY = 'performance_kpi_version_history';
const VERSION_DEPARTMENTS = 'performance_kpi_version_departments';
const VERSION_ROLES = 'performance_kpi_version_roles';
const STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'RETURNED', 'ACTIVE', 'SCHEDULED', 'INACTIVE', 'ARCHIVED', 'SUPERSEDED'];

const tableExists = (queryInterface, table) => queryInterface.tableExists(table);
const indexExists = async (queryInterface, table, name) =>
  (await queryInterface.showIndex(table)).some((index) => index.name === name);
const constraintExists = async (queryInterface, table, name) => {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND CONSTRAINT_NAME = :name`,
    { replacements: { table, name } },
  );
  return rows.length > 0;
};

const addIndex = async (queryInterface, table, fields, name, unique = false) => {
  if (!(await indexExists(queryInterface, table, name))) await queryInterface.addIndex(table, fields, { name, unique });
};

module.exports = {
  async up(queryInterface, Sequelize) {
    if (!(await tableExists(queryInterface, DEFINITION))) {
      await queryInterface.createTable(DEFINITION, {
        id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        company_id: { type: Sequelize.INTEGER, allowNull: false },
        code: { type: Sequelize.STRING(100), allowNull: false },
        latest_business_version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        effective_version_id: { type: Sequelize.BIGINT, allowNull: true },
        created_by_user_id: { type: Sequelize.INTEGER, allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      }, { charset: 'utf8mb4', collate: 'utf8mb4_general_ci' });
    }

    if (!(await tableExists(queryInterface, VERSION))) {
      await queryInterface.createTable(VERSION, {
        id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        definition_id: { type: Sequelize.BIGINT, allowNull: false },
        company_id: { type: Sequelize.INTEGER, allowNull: false },
        business_version: { type: Sequelize.INTEGER, allowNull: false },
        record_version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
        status: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'DRAFT' },
        effective_date: { type: Sequelize.DATEONLY, allowNull: true },
        code: { type: Sequelize.STRING(100), allowNull: false },
        name: { type: Sequelize.STRING(255), allowNull: false },
        description: { type: Sequelize.TEXT, allowNull: true },
        purpose: { type: Sequelize.TEXT, allowNull: true },
        category: { type: Sequelize.STRING(100), allowNull: true },
        unit: { type: Sequelize.STRING(100), allowNull: true },
        direction: { type: Sequelize.STRING(64), allowNull: true },
        frequency: { type: Sequelize.STRING(64), allowNull: true },
        baseline: { type: Sequelize.DECIMAL(18, 6), allowNull: true },
        threshold: { type: Sequelize.DECIMAL(18, 6), allowNull: true },
        target: { type: Sequelize.DECIMAL(18, 6), allowNull: true },
        range_max: { type: Sequelize.DECIMAL(18, 6), allowNull: true },
        stretch: { type: Sequelize.DECIMAL(18, 6), allowNull: true },
        default_weight: { type: Sequelize.DECIMAL(7, 4), allowNull: true },
        min_score: { type: Sequelize.DECIMAL(7, 4), allowNull: false, defaultValue: 0 },
        max_score: { type: Sequelize.DECIMAL(7, 4), allowNull: false, defaultValue: 100 },
        precision: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
        formula: { type: Sequelize.STRING(100), allowNull: true },
        aggregation: { type: Sequelize.STRING(64), allowNull: true },
        source: { type: Sequelize.STRING(100), allowNull: true },
        source_module: { type: Sequelize.STRING(100), allowNull: true },
        owner_employee_id: { type: Sequelize.INTEGER, allowNull: true },
        data_owner_employee_id: { type: Sequelize.INTEGER, allowNull: true },
        validator_employee_id: { type: Sequelize.INTEGER, allowNull: true },
        objective_reference: { type: Sequelize.STRING(191), allowNull: true },
        evidence: { type: Sequelize.STRING(8), allowNull: true },
        evidence_types: { type: Sequelize.JSON, allowNull: true },
        instructions: { type: Sequelize.TEXT, allowNull: true },
        policy: { type: Sequelize.STRING(100), allowNull: true },
        missing: { type: Sequelize.STRING(64), allowNull: true },
        zero: { type: Sequelize.STRING(64), allowNull: true },
        overachievement: { type: Sequelize.STRING(8), allowNull: true },
        custom_target: { type: Sequelize.STRING(8), allowNull: true },
        acknowledgement: { type: Sequelize.STRING(8), allowNull: true },
        approval: { type: Sequelize.STRING(100), allowNull: true },
        applicability_grades: { type: Sequelize.JSON, allowNull: true },
        submitted_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
        submitted_at: { type: Sequelize.DATE, allowNull: true },
        reviewed_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
        reviewed_at: { type: Sequelize.DATE, allowNull: true },
        review_comment: { type: Sequelize.TEXT, allowNull: true },
        published_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
        published_at: { type: Sequelize.DATE, allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      }, { charset: 'utf8mb4', collate: 'utf8mb4_general_ci' });
    }

    if (!(await tableExists(queryInterface, HISTORY))) {
      await queryInterface.createTable(HISTORY, {
        id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        company_id: { type: Sequelize.INTEGER, allowNull: false },
        definition_id: { type: Sequelize.BIGINT, allowNull: false },
        version_id: { type: Sequelize.BIGINT, allowNull: false },
        action: { type: Sequelize.STRING(32), allowNull: false },
        from_status: { type: Sequelize.STRING(32), allowNull: true },
        to_status: { type: Sequelize.STRING(32), allowNull: false },
        actor_user_id: { type: Sequelize.INTEGER, allowNull: false },
        comment: { type: Sequelize.TEXT, allowNull: true },
        record_version: { type: Sequelize.INTEGER, allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false },
      }, { charset: 'utf8mb4', collate: 'utf8mb4_general_ci' });
    }

    for (const [table, column, reference, name] of [
      [DEFINITION, 'company_id', 'companies', 'performance_kpi_definitions_company_fk'],
      [VERSION, 'company_id', 'companies', 'performance_kpi_versions_company_fk'],
      [HISTORY, 'company_id', 'companies', 'performance_kpi_history_company_fk'],
    ]) {
      if (!(await constraintExists(queryInterface, table, name))) await queryInterface.addConstraint(table, { fields: [column], type: 'foreign key', name, references: { table: reference, field: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' });
    }
    for (const [table, column, reference, name, onDelete] of [
      [VERSION, 'definition_id', DEFINITION, 'performance_kpi_versions_definition_fk', 'RESTRICT'],
      [HISTORY, 'definition_id', DEFINITION, 'performance_kpi_history_definition_fk', 'RESTRICT'],
      [HISTORY, 'version_id', VERSION, 'performance_kpi_history_version_fk', 'RESTRICT'],
    ]) {
      if (!(await constraintExists(queryInterface, table, name))) await queryInterface.addConstraint(table, { fields: [column], type: 'foreign key', name, references: { table: reference, field: 'id' }, onUpdate: 'CASCADE', onDelete });
    }
    if (!(await constraintExists(queryInterface, DEFINITION, 'performance_kpi_definitions_effective_version_fk'))) await queryInterface.addConstraint(DEFINITION, { fields: ['effective_version_id'], type: 'foreign key', name: 'performance_kpi_definitions_effective_version_fk', references: { table: VERSION, field: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' });

    for (const [table, column, reference, name] of [
      [VERSION, 'submitted_by_user_id', 'users', 'performance_kpi_versions_submitted_by_fk'],
      [VERSION, 'reviewed_by_user_id', 'users', 'performance_kpi_versions_reviewed_by_fk'],
      [VERSION, 'published_by_user_id', 'users', 'performance_kpi_versions_published_by_fk'],
      [VERSION, 'owner_employee_id', 'employees', 'performance_kpi_versions_owner_employee_fk'],
      [VERSION, 'data_owner_employee_id', 'employees', 'performance_kpi_versions_data_owner_employee_fk'],
      [VERSION, 'validator_employee_id', 'employees', 'performance_kpi_versions_validator_employee_fk'],
      [HISTORY, 'actor_user_id', 'users', 'performance_kpi_history_actor_fk'],
      [DEFINITION, 'created_by_user_id', 'users', 'performance_kpi_definitions_created_by_fk'],
    ]) {
      if (!(await constraintExists(queryInterface, table, name))) await queryInterface.addConstraint(table, { fields: [column], type: 'foreign key', name, references: { table: reference, field: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' });
    }

    if (!(await tableExists(queryInterface, VERSION_DEPARTMENTS))) await queryInterface.createTable(VERSION_DEPARTMENTS, { version_id: { type: Sequelize.BIGINT, primaryKey: true }, department_id: { type: Sequelize.INTEGER, primaryKey: true } });
    if (!(await tableExists(queryInterface, VERSION_ROLES))) await queryInterface.createTable(VERSION_ROLES, { version_id: { type: Sequelize.BIGINT, primaryKey: true }, job_role_id: { type: Sequelize.INTEGER, primaryKey: true } });
    for (const [table, column, reference, name] of [[VERSION_DEPARTMENTS, 'version_id', VERSION, 'performance_kpi_version_departments_version_fk'], [VERSION_DEPARTMENTS, 'department_id', 'departments', 'performance_kpi_version_departments_department_fk'], [VERSION_ROLES, 'version_id', VERSION, 'performance_kpi_version_roles_version_fk'], [VERSION_ROLES, 'job_role_id', 'job_roles', 'performance_kpi_version_roles_job_role_fk']]) {
      if (!(await constraintExists(queryInterface, table, name))) await queryInterface.addConstraint(table, { fields: [column], type: 'foreign key', name, references: { table: reference, field: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' });
    }
    await addIndex(queryInterface, DEFINITION, ['company_id', 'code'], 'performance_kpi_definitions_company_code_unique', true);
    await addIndex(queryInterface, VERSION, ['definition_id', 'business_version'], 'performance_kpi_versions_definition_business_version_unique', true);
    await addIndex(queryInterface, VERSION, ['company_id', 'status', 'effective_date'], 'performance_kpi_versions_company_status_effective_idx');
    await addIndex(queryInterface, HISTORY, ['company_id', 'definition_id', 'created_at'], 'performance_kpi_history_definition_created_idx');
    await addIndex(queryInterface, VERSION_DEPARTMENTS, ['department_id', 'version_id'], 'performance_kpi_version_departments_lookup_idx');
    await addIndex(queryInterface, VERSION_ROLES, ['job_role_id', 'version_id'], 'performance_kpi_version_roles_lookup_idx');
  },
  async down(queryInterface) {
    for (const table of [VERSION_ROLES, VERSION_DEPARTMENTS, HISTORY, VERSION, DEFINITION]) if (await tableExists(queryInterface, table)) await queryInterface.dropTable(table);
  },
};
