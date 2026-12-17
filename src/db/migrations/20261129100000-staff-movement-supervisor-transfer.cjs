'use strict';
// Staff Movement Revision 2: supervisor-led transfer columns and fixed-sequence decision identifiers.
const detailColumns = {
  current_supervisor_id: { references: 'employees', index: 'sm_request_details_current_supervisor_idx' },
  receiving_supervisor_id: { references: 'employees', index: 'sm_request_details_receiving_supervisor_idx' },
  proposed_company_id: { references: 'companies', index: 'sm_request_details_proposed_company_idx' },
};

module.exports = {
  async up(q, S) {
    const details = await q.describeTable('sm_request_details');
    for (const [column, { references, index }] of Object.entries(detailColumns)) {
      if (!details[column]) {
        await q.addColumn('sm_request_details', column, {
          type: S.INTEGER,
          allowNull: true,
          references: { model: references, key: 'id' },
          onDelete: 'RESTRICT',
        });
      }
      const indexes = await q.showIndex('sm_request_details');
      if (!indexes.some((i) => i.name === index)) {
        await q.addIndex('sm_request_details', [column], { name: index });
      }
    }

    const decisions = await q.describeTable('sm_approval_decisions');
    if (!decisions.stage_code) {
      await q.addColumn('sm_approval_decisions', 'stage_code', { type: S.STRING(40), allowNull: true });
    }
    if (!decisions.approval_cycle) {
      await q.addColumn('sm_approval_decisions', 'approval_cycle', { type: S.INTEGER, allowNull: true });
    }
    const stage = decisions.stage_id;
    if (!stage || !/^int/i.test(stage.type)) {
      throw new Error('Unexpected sm_approval_decisions.stage_id definition');
    }
    // The foreign key to sm_approval_stages is kept; only nullability changes.
    if (!stage.allowNull) {
      await q.sequelize.query('ALTER TABLE sm_approval_decisions MODIFY stage_id INT NULL');
    }
  },

  async down(q) {
    const [rows] = await q.sequelize.query(
      'SELECT EXISTS(SELECT 1 FROM sm_approval_decisions WHERE stage_id IS NULL) AS occupied',
    );
    if (Number(rows[0].occupied)) {
      throw new Error('Fixed-sequence decision history requires the nullable stage_id');
    }
    await q.sequelize.query('ALTER TABLE sm_approval_decisions MODIFY stage_id INT NOT NULL');
    const decisions = await q.describeTable('sm_approval_decisions');
    for (const column of ['approval_cycle', 'stage_code']) {
      if (decisions[column]) {
        await q.removeColumn('sm_approval_decisions', column);
      }
    }
    const details = await q.describeTable('sm_request_details');
    for (const [column, { index }] of Object.entries(detailColumns)) {
      if (!details[column]) {
        continue;
      }
      const constraints = await q.getForeignKeyReferencesForTable('sm_request_details');
      for (const fk of constraints.filter((c) => c.columnName === column)) {
        await q.removeConstraint('sm_request_details', fk.constraintName);
      }
      const indexes = await q.showIndex('sm_request_details');
      if (indexes.some((i) => i.name === index)) {
        await q.removeIndex('sm_request_details', index);
      }
      await q.removeColumn('sm_request_details', column);
    }
  },
};
