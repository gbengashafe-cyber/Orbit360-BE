'use strict';

const PERMISSIONS = [
  ['APPROVE_JOB_POSTINGS', 'Approve job postings'],
  ['APPROVE_DOCUMENT_DELETION', 'Approve HR document and folder deletion requests'],
  ['APPROVE_EMPLOYEES', 'Approve employee changes'],
  ['APPROVE_PAYROLL_OVERRIDE', 'Approve payroll overrides'],
  ['APPROVE_PAYROLLS', 'Approve payrolls'],
  ['APPROVE_EXITS', 'Approve employee exits'],
  ['APPROVE_RECRUITMENTS', 'Approve recruitment actions'],
  ['APPROVE_TRAINING_REQUESTS', 'Approve training requests'],
  ['APPROVE_LOANS', 'Approve loan requests'],
  ['LIST_LOANS', 'View loan records'],
  ['LIST_PAYROLLS', 'View payroll records'],
  ['LIST_EMPLOYEES', 'View employee records'],
  ['LIST_TRAINING_REQUESTS', 'View training requests'],
  ['MANAGE_RECRUITMENT', 'Manage recruitment'],
  ['MANAGE_LOANS', 'Manage loans'],
  ['MANAGE_ONBOARDING', 'Manage onboarding'],
  ['MANAGE_PAYROLLS', 'Manage payroll'],
  ['MANAGE_EXITS', 'Manage employee exits'],
  ['MANAGE_USERS', 'Manage user accounts'],
  ['MANAGE_DOCUMENTS', 'Manage HR documents'],
  ['MANAGE_EMPLOYEES', 'Manage employee records'],
  ['MANAGE_JOB_POSTINGS', 'Manage job postings'],
  ['MANAGE_TRAINING_REQUESTS', 'Manage training requests'],
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const [permissionTables] = await queryInterface.sequelize.query(
        `
        SELECT TABLE_NAME
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'permissions';
        `,
        { transaction },
      );

      if (permissionTables.length === 0) {
        await queryInterface.createTable(
          'permissions',
          {
            code: {
              type: Sequelize.STRING(50),
              primaryKey: true,
              allowNull: false,
            },
            description: {
              type: Sequelize.STRING(255),
              allowNull: false,
            },
            created_at: {
              type: Sequelize.DATE,
              allowNull: false,
            },
            updated_at: {
              type: Sequelize.DATE,
              allowNull: false,
            },
          },
          { transaction },
        );
      }

      const permissionValues = PERMISSIONS.map(
        ([code, description]) =>
          `('${code}', '${description.replace(/'/g, "''")}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      ).join(', ');

      await queryInterface.sequelize.query(
        `
        INSERT INTO permissions (code, description, created_at, updated_at)
        VALUES ${permissionValues}
        ON DUPLICATE KEY UPDATE
          description = VALUES(description),
          updated_at = VALUES(updated_at);
        `,
        { transaction },
      );

      const [permissionColumns] = await queryInterface.sequelize.query(
        `
        SELECT TABLE_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, CHARACTER_SET_NAME, COLLATION_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND ((TABLE_NAME = 'permissions' AND COLUMN_NAME = 'code')
            OR (TABLE_NAME = 'job_role_permissions' AND COLUMN_NAME = 'permission'));
        `,
        { transaction },
      );
      const catalogColumn = permissionColumns.find(({ TABLE_NAME }) => TABLE_NAME === 'permissions');
      const grantsColumn = permissionColumns.find(({ TABLE_NAME }) => TABLE_NAME === 'job_role_permissions');

      if (!catalogColumn || !grantsColumn || !catalogColumn.CHARACTER_MAXIMUM_LENGTH) {
        throw new Error('Unable to verify permission column definitions for the foreign key.');
      }

      const maxPermissionLength = Number(catalogColumn.CHARACTER_MAXIMUM_LENGTH);
      const [oversizedPermissions] = await queryInterface.sequelize.query(
        `
        SELECT COUNT(*) AS count
        FROM job_role_permissions
        WHERE CHAR_LENGTH(permission) > :maxPermissionLength;
        `,
        { replacements: { maxPermissionLength }, transaction },
      );

      if (Number(oversizedPermissions[0].count) > 0) {
        throw new Error(
          `Existing permission values exceed the catalog column limit of ${maxPermissionLength} characters.`,
        );
      }

      if (
        grantsColumn.DATA_TYPE !== catalogColumn.DATA_TYPE ||
        Number(grantsColumn.CHARACTER_MAXIMUM_LENGTH) !== maxPermissionLength ||
        grantsColumn.CHARACTER_SET_NAME !== catalogColumn.CHARACTER_SET_NAME ||
        grantsColumn.COLLATION_NAME !== catalogColumn.COLLATION_NAME
      ) {
        if (
          !/^[A-Za-z0-9_]+$/.test(catalogColumn.CHARACTER_SET_NAME || '') ||
          !/^[A-Za-z0-9_]+$/.test(catalogColumn.COLLATION_NAME || '')
        ) {
          throw new Error('Unable to safely align the permission column character set and collation.');
        }

        await queryInterface.sequelize.query(
          `
          ALTER TABLE job_role_permissions
          MODIFY COLUMN permission VARCHAR(${maxPermissionLength})
            CHARACTER SET ${catalogColumn.CHARACTER_SET_NAME}
            COLLATE ${catalogColumn.COLLATION_NAME}
            NOT NULL;
          `,
          { transaction },
        );
      }

      await queryInterface.sequelize.query(
        `
        INSERT IGNORE INTO permissions (code, description, created_at, updated_at)
        SELECT DISTINCT permission, CONCAT('Legacy permission: ', permission), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM job_role_permissions;
        `,
        { transaction },
      );

      const [foreignKeys] = await queryInterface.sequelize.query(
        `
        SELECT CONSTRAINT_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE CONSTRAINT_SCHEMA = DATABASE()
          AND TABLE_NAME = 'job_role_permissions'
          AND COLUMN_NAME = 'permission'
          AND REFERENCED_TABLE_NAME = 'permissions'
          AND REFERENCED_COLUMN_NAME = 'code';
        `,
        { transaction },
      );

      if (foreignKeys.length === 0) {
        await queryInterface.addConstraint('job_role_permissions', {
          fields: ['permission'],
          type: 'foreign key',
          name: 'job_role_permissions_permission_fkey',
          references: {
            table: 'permissions',
            field: 'code',
          },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
          transaction,
        });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const [foreignKeys] = await queryInterface.sequelize.query(
        `
        SELECT DISTINCT CONSTRAINT_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE CONSTRAINT_SCHEMA = DATABASE()
          AND TABLE_NAME = 'job_role_permissions'
          AND COLUMN_NAME = 'permission'
          AND REFERENCED_TABLE_NAME = 'permissions'
          AND REFERENCED_COLUMN_NAME = 'code';
        `,
        { transaction },
      );

      for (const { CONSTRAINT_NAME: constraintName } of foreignKeys) {
        await queryInterface.removeConstraint('job_role_permissions', constraintName, { transaction });
      }

      await queryInterface.dropTable('permissions', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
