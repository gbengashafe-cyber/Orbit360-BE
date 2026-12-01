'use strict';

const PROFILE_TYPES = ['ADMIN', 'EMPLOYEE'];
const PERMISSION_SETS = ['USER_ADMIN', 'AUDIT'];

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.changeColumn(
        'users',
        'profile_type',
        { type: Sequelize.ENUM(...PROFILE_TYPES), allowNull: false, defaultValue: 'EMPLOYEE' },
        { transaction },
      );
      await queryInterface.changeColumn(
        'users',
        'permission_set',
        { type: Sequelize.ENUM(...PERMISSION_SETS), allowNull: true, defaultValue: null },
        { transaction },
      );
      await queryInterface.sequelize.query(
        'UPDATE users SET profile_type = UPPER(profile_type), permission_set = UPPER(permission_set);',
        { transaction },
      );
      await queryInterface.changeColumn(
        'users',
        'profile_type',
        { type: Sequelize.ENUM('ADMIN', 'EMPLOYEE'), allowNull: false, defaultValue: 'EMPLOYEE' },
        { transaction },
      );
      await queryInterface.changeColumn(
        'users',
        'permission_set',
        { type: Sequelize.ENUM('USER_ADMIN', 'AUDIT'), allowNull: true, defaultValue: null },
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
      await queryInterface.changeColumn(
        'users',
        'permission_set',
        { type: Sequelize.ENUM(...PERMISSION_SETS), allowNull: true, defaultValue: null },
        { transaction },
      );
      await queryInterface.sequelize.query(
        'UPDATE users SET profile_type = LOWER(profile_type), permission_set = LOWER(permission_set);',
        { transaction },
      );
      await queryInterface.changeColumn(
        'users',
        'profile_type',
        { type: Sequelize.ENUM('admin', 'employee'), allowNull: false, defaultValue: 'employee' },
        { transaction },
      );
      await queryInterface.changeColumn(
        'users',
        'permission_set',
        { type: Sequelize.ENUM('user_admin', 'audit'), allowNull: true, defaultValue: null },
        { transaction },
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
