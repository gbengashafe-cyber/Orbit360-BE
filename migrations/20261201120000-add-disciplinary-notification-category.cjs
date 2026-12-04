const previous = ['LEAVE', 'LOAN', 'TRAINING', 'RELIEVER', 'COMPLAINT', 'GENERAL', 'EXIT', 'EMPLOYEE_MANAGEMENT', 'RECRUITMENT', 'PAYROLL', 'DOCUMENTS', 'ONBOARDING'];
const tables = ['notifications', 'notification_preferences'];

async function setCategories(query, Sequelize, categories) {
  for (const table of tables) {
    await query.changeColumn(table, 'category', { type: Sequelize.ENUM(...categories), allowNull: false });
  }
}

module.exports = {
  up: (query, Sequelize) => setCategories(query, Sequelize, [...previous, 'DISCIPLINARY']),
  async down(query, Sequelize) {
    for (const table of tables) {
      const [rows] = await query.sequelize.query("SELECT COUNT(*) AS total FROM " + table + " WHERE category='DISCIPLINARY'");
      if (Number(rows[0].total)) throw new Error('Disciplinary notifications or preferences are in use.');
    }
    await setCategories(query, Sequelize, previous);
  },
};
