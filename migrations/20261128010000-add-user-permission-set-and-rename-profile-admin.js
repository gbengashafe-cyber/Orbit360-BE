'use strict';

const PROFILE_TYPES = ['platform_admin', 'admin', 'employee'];
const PERMISSION_SETS = ['user_admin', 'audit'];

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.changeColumn(
        'users',
        'profile_type',
        { type: Sequelize.ENUM(...PROFILE_TYPES), allowNull: false, defaultValue: 'employee' },
        { transaction },
      );
      await queryInterface.addColumn(
        'users',
        'permission_set',
        { type: Sequelize.ENUM(...PERMISSION_SETS), allowNull: true, defaultValue: null },
        { transaction },
      );
      await queryInterface.sequelize.query(
        "UPDATE users SET profile_type = 'admin', permission_set = 'user_admin' WHERE profile_type = 'platform_admin';",
        { transaction },
      );
      await queryInterface.changeColumn(
        'users',
        'profile_type',
        { type: Sequelize.ENUM('admin', 'employee'), allowNull: false, defaultValue: 'employee' },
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
        'users',
        'profile_type',
        { type: Sequelize.ENUM(...PROFILE_TYPES), allowNull: false, defaultValue: 'employee' },
        { transaction },
      );
      await queryInterface.sequelize.query("UPDATE users SET profile_type = 'platform_admin' WHERE profile_type = 'admin';", {
        transaction,
      });
      await queryInterface.removeColumn('users', 'permission_set', { transaction });
      await queryInterface.changeColumn(
        'users',
        'profile_type',
        { type: Sequelize.ENUM('platform_admin', 'employee'), allowNull: false, defaultValue: 'employee' },
        { transaction },
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
