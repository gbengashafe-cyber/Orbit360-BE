'use strict';
// Staff Movement Revision 2 (D20): explicit, effective-dated HR organizational scope grants.
// company_id NULL is a deliberately granted group-wide scope.
module.exports = {
  async up(q, S) {
    if ((await q.showAllTables()).includes('sm_hr_scopes')) {
      return;
    }
    const fk = (model, allowNull = false) => ({
      type: S.INTEGER,
      allowNull,
      references: { model, key: 'id' },
      onDelete: 'RESTRICT',
    });
    await q.createTable('sm_hr_scopes', {
      id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: fk('users'),
      authority: { type: S.STRING(16), allowNull: false },
      company_id: fk('companies', true),
      starts_on: { type: S.DATEONLY, allowNull: false },
      ends_on: { type: S.DATEONLY, allowNull: true },
      active: { type: S.BOOLEAN, allowNull: false, defaultValue: true },
      granted_by: fk('users'),
      revoked_by: fk('users', true),
      created_at: { type: S.DATE, allowNull: false },
      updated_at: { type: S.DATE, allowNull: false },
    });
    await q.addIndex('sm_hr_scopes', ['user_id', 'authority', 'active'], { name: 'sm_hr_scopes_user_authority_idx' });
  },

  async down(q) {
    if (!(await q.showAllTables()).includes('sm_hr_scopes')) {
      return;
    }
    const [rows] = await q.sequelize.query('SELECT COUNT(*) AS n FROM sm_hr_scopes');
    if (Number(rows[0].n)) {
      throw new Error('HR scope grants exist; archive them before removing the table');
    }
    await q.dropTable('sm_hr_scopes');
  },
};
