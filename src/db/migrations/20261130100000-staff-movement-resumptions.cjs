'use strict';
// Staff Movement Revision 3 (D5, D6): resumption evidence, one row per completed movement.
module.exports = {
  async up(q, S) {
    if ((await q.showAllTables()).includes('sm_resumptions')) {
      return;
    }
    const fk = (model, allowNull = false) => ({
      type: S.INTEGER,
      allowNull,
      references: { model, key: 'id' },
      onDelete: 'RESTRICT',
    });
    await q.createTable('sm_resumptions', {
      request_id: { ...fk('sm_requests'), primaryKey: true },
      expected_date: { type: S.DATEONLY, allowNull: false },
      actual_date: { type: S.DATEONLY, allowNull: false },
      confirmed_by_user_id: fk('users'),
      confirmed_by_employee_id: fk('employees'),
      confirmed_at: { type: S.DATE, allowNull: false },
      late_reason: { type: S.TEXT, allowNull: true },
      date_authorization_id: fk('sm_approval_decisions', true),
      payroll_period: { type: S.STRING(7), allowNull: true },
      created_at: { type: S.DATE, allowNull: false },
      updated_at: { type: S.DATE, allowNull: false },
    });
  },
  async down(q) {
    if (!(await q.showAllTables()).includes('sm_resumptions')) {
      return;
    }
    const [rows] = await q.sequelize.query('SELECT COUNT(*) AS n FROM sm_resumptions');
    if (Number(rows[0].n)) {
      throw new Error('Resumption evidence exists; archive it before removing the table');
    }
    await q.dropTable('sm_resumptions');
  },
};
