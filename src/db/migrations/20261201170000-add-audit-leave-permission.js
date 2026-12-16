'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `INSERT INTO permissions (code, description, created_at, updated_at)
       VALUES ('AUDIT_LIST_LEAVES', 'View restricted leave request data for audit', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE description = VALUES(description), updated_at = VALUES(updated_at)`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DELETE FROM permissions WHERE code = 'AUDIT_LIST_LEAVES'
       AND NOT EXISTS (SELECT 1 FROM job_role_permissions WHERE job_role_permissions.permission = permissions.code)`,
    );
  },
};
