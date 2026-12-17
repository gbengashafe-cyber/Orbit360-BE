'use strict';
module.exports = {
  async up(q) {
    await q.sequelize.query(
      'ALTER TABLE sm_requests MODIFY workflow_version_id INT NULL, MODIFY category_id INT NULL, MODIFY effective_date DATE NULL',
    );
    await q.sequelize.query('ALTER TABLE sm_request_details MODIFY proposed_department_id INT NULL');
  },
  async down(q) {
    const [rows] = await q.sequelize.query(
      'SELECT (EXISTS(SELECT 1 FROM sm_requests WHERE workflow_version_id IS NULL OR category_id IS NULL OR effective_date IS NULL) OR EXISTS(SELECT 1 FROM sm_request_details WHERE proposed_department_id IS NULL)) AS occupied',
    );
    if (Number(rows[0].occupied)) {
      throw Error('Incomplete draft history requires the nullable schema');
    }
    await q.sequelize.query(
      'ALTER TABLE sm_requests MODIFY workflow_version_id INT NOT NULL, MODIFY category_id INT NOT NULL, MODIFY effective_date DATE NOT NULL',
    );
    await q.sequelize.query('ALTER TABLE sm_request_details MODIFY proposed_department_id INT NOT NULL');
  },
};
