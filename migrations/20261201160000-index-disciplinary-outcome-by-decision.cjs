// A single report can impose the same type of sanction on different allegations.
const table = 'disciplinary_employee_outcomes';
const previous = 'disciplinary_outcome_idempotency_unique';
const current = 'disciplinary_outcome_decision_unique';
module.exports = {
  async up(q) {
    const indexes = await q.showIndex(table);
    if (!indexes.some((i) => i.name === current))
      await q.addIndex(table, ['case_id', 'report_version_id', 'decision_id'], { name: current, unique: true });
    if (indexes.some((i) => i.name === previous)) await q.removeIndex(table, previous);
  },
  async down(q) {
    const indexes = await q.showIndex(table);
    // MySQL refuses the narrower index if existing outcomes would be lost.
    if (!indexes.some((i) => i.name === previous))
      await q.addIndex(table, ['case_id', 'report_version_id', 'decision_name'], { name: previous, unique: true });
    if (indexes.some((i) => i.name === current)) await q.removeIndex(table, current);
  },
};
