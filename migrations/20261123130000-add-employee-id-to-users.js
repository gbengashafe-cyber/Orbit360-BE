'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const usersDefinition = await queryInterface.describeTable('users', { transaction });

      if (!usersDefinition.employee_id) {
        await queryInterface.addColumn(
          'users',
          'employee_id',
          {
            type: Sequelize.INTEGER,
            allowNull: true,
          },
          { transaction },
        );
      }

      await queryInterface.sequelize.query(
        `
        UPDATE users u
        INNER JOIN employees e ON e.email = u.email
        SET u.employee_id = e.id
        WHERE u.employee_id IS NULL;
        `,
        { transaction },
      );

      const [foreignKeys] = await queryInterface.sequelize.query(
        `
        SELECT CONSTRAINT_NAME
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE CONSTRAINT_SCHEMA = DATABASE()
          AND TABLE_NAME = 'users'
          AND COLUMN_NAME = 'employee_id'
          AND REFERENCED_TABLE_NAME = 'employees'
          AND REFERENCED_COLUMN_NAME = 'id';
        `,
        { transaction },
      );

      if (foreignKeys.length === 0) {
        await queryInterface.addConstraint('users', {
          fields: ['employee_id'],
          type: 'foreign key',
          name: 'users_employee_id_fkey',
          references: {
            table: 'employees',
            field: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          transaction,
        });
      }

      const [uniqueIndexes] = await queryInterface.sequelize.query(
        `
        SELECT INDEX_NAME
        FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'users'
        GROUP BY INDEX_NAME
        HAVING MIN(NON_UNIQUE) = 0
          AND COUNT(*) = 1
          AND MAX(COLUMN_NAME = 'employee_id') = 1;
        `,
        { transaction },
      );

      if (uniqueIndexes.length === 0) {
        await queryInterface.addIndex('users', ['employee_id'], {
          unique: true,
          name: 'users_employee_id_unique',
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
      const usersDefinition = await queryInterface.describeTable('users', { transaction });

      if (usersDefinition.employee_id) {
        const [foreignKeys] = await queryInterface.sequelize.query(
          `
          SELECT DISTINCT CONSTRAINT_NAME
          FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
          WHERE CONSTRAINT_SCHEMA = DATABASE()
            AND TABLE_NAME = 'users'
            AND COLUMN_NAME = 'employee_id'
            AND REFERENCED_TABLE_NAME = 'employees'
            AND REFERENCED_COLUMN_NAME = 'id';
          `,
          { transaction },
        );

        for (const { CONSTRAINT_NAME: constraintName } of foreignKeys) {
          await queryInterface.removeConstraint('users', constraintName, { transaction });
        }

        await queryInterface.removeColumn('users', 'employee_id', { transaction });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
