'use strict';

const ACCOUNT_TYPES = ['platform_admin', 'employee'];

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      let usersDefinition = await queryInterface.describeTable('users', { transaction });

      if (!usersDefinition.account_type) {
        await queryInterface.addColumn(
          'users',
          'account_type',
          {
            type: Sequelize.STRING(32),
            allowNull: true,
          },
          { transaction },
        );
        usersDefinition = await queryInterface.describeTable('users', { transaction });
      }

      if (usersDefinition.role) {
        await queryInterface.sequelize.query(
          `
          UPDATE users
          SET account_type = CASE
            WHEN account_type IN ('platform_admin', 'employee') THEN account_type
            WHEN role = 'admin' THEN 'platform_admin'
            ELSE 'employee'
          END;
          `,
          { transaction },
        );
      } else {
        await queryInterface.sequelize.query(
          `
          UPDATE users
          SET account_type = 'employee'
          WHERE account_type IS NULL
            OR account_type NOT IN ('platform_admin', 'employee');
          `,
          { transaction },
        );
      }

      await queryInterface.changeColumn(
        'users',
        'account_type',
        {
          type: Sequelize.ENUM(...ACCOUNT_TYPES),
          allowNull: false,
          defaultValue: 'employee',
        },
        { transaction },
      );

      if (usersDefinition.role) {
        await queryInterface.removeColumn('users', 'role', { transaction });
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

      if (!usersDefinition.role) {
        await queryInterface.addColumn(
          'users',
          'role',
          {
            type: Sequelize.ENUM('admin', 'user'),
            allowNull: true,
          },
          { transaction },
        );
      }

      if (usersDefinition.account_type) {
        await queryInterface.sequelize.query(
          `
          UPDATE users
          SET role = CASE WHEN account_type = 'platform_admin' THEN 'admin' ELSE 'user' END;
          `,
          { transaction },
        );
        await queryInterface.removeColumn('users', 'account_type', { transaction });
      }

      await queryInterface.changeColumn(
        'users',
        'role',
        {
          type: Sequelize.ENUM('admin', 'user'),
          allowNull: false,
          defaultValue: 'user',
        },
        { transaction },
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
