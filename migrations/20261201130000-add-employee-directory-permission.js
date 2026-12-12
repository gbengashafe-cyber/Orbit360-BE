'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `INSERT INTO permissions (code, description, created_at, updated_at)
       VALUES ('LIST_EMPLOYEE_DIRECTORY', 'View the basic employee directory', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
              ('VIEW_AUDIT_LOGS', 'View audit event metadata', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE description = VALUES(description), updated_at = VALUES(updated_at)`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DELETE FROM permissions WHERE code IN ('LIST_EMPLOYEE_DIRECTORY', 'VIEW_AUDIT_LOGS')
       AND NOT EXISTS (SELECT 1 FROM job_role_permissions WHERE job_role_permissions.permission = permissions.code)`,
    );
  },
};
