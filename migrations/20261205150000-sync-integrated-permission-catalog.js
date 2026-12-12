'use strict';

const PERMISSIONS = [
  ['VIEW_HR_ANALYTICS', 'View HR analytics'],
  ['MANAGE_STAFF_MOVEMENT_CONFIGURATION', 'Manage staff movement configuration'],
  ['SUPERVISE_EMPLOYEES', 'Supervise employees'],
  ['REVIEW_STAFF_MOVEMENT', 'Review staff movement'],
  ['APPROVE_STAFF_MOVEMENT', 'Approve staff movement'],
  ['APPROVE_COMPLAINTS', 'Approve complaints'],
  ['MANAGE_COMPLAINTS', 'Manage complaints'],
];

module.exports = {
  async up(queryInterface) {
    const values = PERMISSIONS.map(
      ([code, description]) => `('${code}', '${description.replace(/'/g, "''")}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    ).join(', ');
    await queryInterface.sequelize.query(
      `INSERT INTO permissions (code, description, created_at, updated_at)
       VALUES ${values}
       ON DUPLICATE KEY UPDATE description = VALUES(description), updated_at = VALUES(updated_at)`,
    );
  },

  async down() {
    // Catalog rows are intentionally retained: existing role grants may reference them.
  },
};
