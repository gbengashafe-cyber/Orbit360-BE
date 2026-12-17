'use strict';
// Revision 3 (D11, D26): append-only organizational assignment history for Staff Movement and Employee Management.
module.exports = {
  async up(q, S) {
    if ((await q.showAllTables()).includes('employee_assignment_history')) {
      return;
    }
    const fk = (model, allowNull = true) => ({
      type: S.INTEGER,
      allowNull,
      references: { model, key: 'id' },
      onDelete: 'RESTRICT',
    });
    await q.createTable('employee_assignment_history', {
      id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
      employee_id: fk('employees', false),
      previous_company_id: fk('companies'),
      new_company_id: fk('companies'),
      previous_department_id: fk('departments'),
      new_department_id: fk('departments'),
      previous_supervisor_id: fk('employees'),
      new_supervisor_id: fk('employees'),
      effective_date: { type: S.DATEONLY, allowNull: false },
      applied_at: { type: S.DATE, allowNull: false },
      source: { type: S.STRING(32), allowNull: false },
      source_id: { type: S.INTEGER, allowNull: false },
      source_reference: { type: S.STRING(40), allowNull: true },
      applied_by_user_id: fk('users', false),
      created_at: { type: S.DATE, allowNull: false },
      updated_at: { type: S.DATE, allowNull: false },
    });
    await q.addIndex('employee_assignment_history', ['employee_id', 'applied_at'], {
      name: 'employee_assignment_history_employee_idx',
    });
    await q.addIndex('employee_assignment_history', ['source', 'source_id'], { name: 'employee_assignment_history_source_idx' });
  },
  async down(q) {
    if (!(await q.showAllTables()).includes('employee_assignment_history')) {
      return;
    }
    const [rows] = await q.sequelize.query('SELECT COUNT(*) AS n FROM employee_assignment_history');
    if (Number(rows[0].n)) {
      throw new Error('Assignment history exists; archive it before removing the table');
    }
    await q.dropTable('employee_assignment_history');
  },
};
