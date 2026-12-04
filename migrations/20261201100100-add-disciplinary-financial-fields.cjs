const TABLE = 'disciplinary_investigation_reports';

const COLUMNS = {
  financial_loss_established: { type: 'STRING', length: 30, allowNull: true },
  confirmed_financial_loss: { type: 'DECIMAL', precision: 19, scale: 4, allowNull: true },
  confirmed_financial_exposure: { type: 'DECIMAL', precision: 19, scale: 4, allowNull: true },
  amount_recovered: { type: 'DECIMAL', precision: 19, scale: 4, allowNull: true },
  currency: { type: 'STRING', length: 3, allowNull: true },
  financial_assessment_basis: { type: 'TEXT', allowNull: true },
};

module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const tables = await queryInterface.showAllTables({ transaction });
      if (!tables.includes(TABLE)) throw new Error(`${TABLE} must exist before adding financial fields`);
      const existing = await queryInterface.describeTable(TABLE, { transaction });
      for (const [name, definition] of Object.entries(COLUMNS)) {
        if (!existing[name]) {
          const type =
            definition.type === 'DECIMAL'
              ? Sequelize.DECIMAL(definition.precision, definition.scale)
              : definition.type === 'STRING'
                ? Sequelize.STRING(definition.length)
                : Sequelize.TEXT;
          await queryInterface.addColumn(TABLE, name, { type, allowNull: definition.allowNull }, { transaction });
        }
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const tables = await queryInterface.showAllTables({ transaction });
      if (tables.includes(TABLE)) {
        const existing = await queryInterface.describeTable(TABLE, { transaction });
        for (const name of Object.keys(COLUMNS))
          if (existing[name]) await queryInterface.removeColumn(TABLE, name, { transaction });
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
