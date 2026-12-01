'use strict';

const USER_COLUMNS = ['job_role_id', 'department_id'];

module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const usersDefinition = await queryInterface.describeTable('users', { transaction });

      for (const column of USER_COLUMNS) {
        if (!usersDefinition[column]) {
          continue;
        }

        const [foreignKeys] = await queryInterface.sequelize.query(
          `
          SELECT DISTINCT CONSTRAINT_NAME
          FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
          WHERE CONSTRAINT_SCHEMA = DATABASE()
            AND TABLE_NAME = 'users'
            AND COLUMN_NAME = :column
            AND REFERENCED_TABLE_NAME IS NOT NULL;
          `,
          { replacements: { column }, transaction },
        );

        for (const { CONSTRAINT_NAME: constraintName } of foreignKeys) {
          await queryInterface.removeConstraint('users', constraintName, { transaction });
        }

        await queryInterface.removeColumn('users', column, { transaction });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const usersDefinition = await queryInterface.describeTable('users', { transaction });

      if (!usersDefinition.job_role_id) {
        await queryInterface.addColumn(
          'users',
          'job_role_id',
          {
            type: Sequelize.INTEGER,
            allowNull: true,
          },
          { transaction },
        );
      }

      if (!usersDefinition.department_id) {
        await queryInterface.addColumn(
          'users',
          'department_id',
          {
            type: Sequelize.INTEGER,
            allowNull: true,
          },
          { transaction },
        );
      }

      await queryInterface.addConstraint('users', {
        fields: ['job_role_id'],
        type: 'foreign key',
        name: 'users_job_role_id_fkey',
        references: {
          table: 'job_roles',
          field: 'id',
        },
        transaction,
      });

      await queryInterface.addConstraint('users', {
        fields: ['department_id'],
        type: 'foreign key',
        name: 'users_department_id_fkey',
        references: {
          table: 'departments',
          field: 'id',
        },
        transaction,
      });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
