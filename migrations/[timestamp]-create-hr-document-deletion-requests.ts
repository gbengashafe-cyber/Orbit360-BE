import { DataTypes, QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  const exists = await queryInterface.tableExists('hr_document_deletion_requests');
  if (!exists) await queryInterface.createTable('hr_document_deletion_requests', {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    documentOrFolderId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: 'document_or_folder_id',
    },
    deletionType: {
      type: DataTypes.ENUM('DOCUMENT', 'FOLDER'),
      allowNull: false,
      field: 'deletion_type',
    },
    itemName: {
      type: DataTypes.STRING(255),
      allowNull: false,
      field: 'item_name',
    },
    requestedBy: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'requested_by',
      references: {
        model: 'users',
        key: 'id',
      },
      onDelete: 'SET NULL',
    },
    reviewedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'reviewed_by',
      references: {
        model: 'users',
        key: 'id',
      },
      onDelete: 'SET NULL',
    },
    status: {
      type: DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
      defaultValue: 'PENDING_APPROVAL',
      allowNull: false,
    },
    requesterComment: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'requester_comment',
    },
    reviewerComment: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: 'reviewer_comment',
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
      field: 'created_at',
    },
    reviewedDate: {
      type: DataTypes.DATE,
      allowNull: true,
      field: 'reviewed_date',
    },
  });

  // Add indexes
  const indexes = await queryInterface.showIndex('hr_document_deletion_requests');
  const addIndex = async (fields: string[]) => {
    if (!indexes.some((index) => index.fields?.map((field) => field.attribute).join(',') === fields.join(',')))
      await queryInterface.addIndex('hr_document_deletion_requests', fields);
  };
  await addIndex(['document_or_folder_id']);
  await addIndex(['requested_by']);
  await addIndex(['reviewed_by']);
  await addIndex(['status']);
  await addIndex(['deletion_type']);
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.dropTable('hr_document_deletion_requests');
}
