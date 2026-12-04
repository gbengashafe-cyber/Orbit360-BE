module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const existing = await queryInterface.describeTable('disciplinary_evidence_attachments', { transaction });
      const columns = {
        scan_status: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'PENDING_SCAN' },
        detected_mime_type: { type: Sequelize.STRING(150), allowNull: true },
        quarantined_at: { type: Sequelize.DATE, allowNull: true },
        verified_at: { type: Sequelize.DATE, allowNull: true },
      };
      for (const [name, definition] of Object.entries(columns))
        if (!existing[name])
          await queryInterface.addColumn('disciplinary_evidence_attachments', name, definition, { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const existing = await queryInterface.describeTable('disciplinary_evidence_attachments', { transaction });
      for (const name of ['scan_status', 'detected_mime_type', 'quarantined_at', 'verified_at'])
        if (existing[name]) await queryInterface.removeColumn('disciplinary_evidence_attachments', name, { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
