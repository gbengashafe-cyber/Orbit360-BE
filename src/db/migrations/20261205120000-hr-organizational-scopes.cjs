'use strict';

// Shared, effective-dated HR-to-SBU responsibility assignments.
// A NULL company_id is an explicit group-wide grant; absence of rows grants no access.
module.exports = {
  async up(q, S) {
    if ((await q.showAllTables()).includes('hr_organizational_scopes')) return;

    const fk = (model, allowNull = false) => ({
      type: S.INTEGER,
      allowNull,
      references: { model, key: 'id' },
      onDelete: 'RESTRICT',
      onUpdate: 'CASCADE',
    });

    await q.createTable('hr_organizational_scopes', {
      id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: fk('users'),
      company_id: fk('companies', true),
      starts_on: { type: S.DATEONLY, allowNull: false },
      ends_on: { type: S.DATEONLY, allowNull: true },
      active: { type: S.BOOLEAN, allowNull: false, defaultValue: true },
      granted_by: fk('users'),
      revoked_by: fk('users', true),
      created_at: { type: S.DATE, allowNull: false },
      updated_at: { type: S.DATE, allowNull: false },
    });
    await q.sequelize.query(
      'ALTER TABLE hr_organizational_scopes ADD CONSTRAINT hr_org_scopes_valid_dates CHECK (ends_on IS NULL OR ends_on >= starts_on)',
    );
    await q.sequelize.query(
      'ALTER TABLE hr_organizational_scopes ADD COLUMN active_scope_key INTEGER GENERATED ALWAYS AS (CASE WHEN active = 1 THEN COALESCE(company_id, 0) ELSE NULL END) VIRTUAL',
    );
    await q.addIndex('hr_organizational_scopes', ['user_id', 'active', 'starts_on', 'ends_on'], {
      name: 'hr_org_scopes_user_effective_idx',
    });
    await q.addIndex('hr_organizational_scopes', ['user_id', 'active_scope_key'], {
      name: 'hr_org_scopes_one_active_scope',
      unique: true,
    });
  },

  async down(q) {
    if (!(await q.showAllTables()).includes('hr_organizational_scopes')) return;
    const [rows] = await q.sequelize.query('SELECT COUNT(*) AS n FROM hr_organizational_scopes');
    if (Number(rows[0].n)) throw new Error('HR organizational scope grants exist; archive them before removing the table');
    await q.dropTable('hr_organizational_scopes');
  },
};
