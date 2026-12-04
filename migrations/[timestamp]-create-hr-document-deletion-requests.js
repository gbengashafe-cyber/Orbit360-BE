"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.down = exports.up = void 0;
const sequelize_1 = require("sequelize");
async function up(queryInterface) {
    const exists = await queryInterface.tableExists('hr_document_deletion_requests');
    if (!exists) await queryInterface.createTable('hr_document_deletion_requests', {
        id: {
            type: sequelize_1.DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },
        documentOrFolderId: {
            type: sequelize_1.DataTypes.UUID,
            allowNull: false,
            field: 'document_or_folder_id',
        },
        deletionType: {
            type: sequelize_1.DataTypes.ENUM('DOCUMENT', 'FOLDER'),
            allowNull: false,
            field: 'deletion_type',
        },
        itemName: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: false,
            field: 'item_name',
        },
        requestedBy: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
            field: 'requested_by',
            references: {
                model: 'users',
                key: 'id',
            },
            onDelete: 'SET NULL',
        },
        reviewedBy: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
            field: 'reviewed_by',
            references: {
                model: 'users',
                key: 'id',
            },
            onDelete: 'SET NULL',
        },
        status: {
            type: sequelize_1.DataTypes.ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
            defaultValue: 'PENDING_APPROVAL',
            allowNull: false,
        },
        requesterComment: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
            field: 'requester_comment',
        },
        reviewerComment: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
            field: 'reviewer_comment',
        },
        createdAt: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
            field: 'created_at',
        },
        reviewedDate: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
            field: 'reviewed_date',
        },
    });
    // Add indexes
    const indexes = await queryInterface.showIndex('hr_document_deletion_requests');
    const addIndex = async (fields) => {
        if (!indexes.some((index) => index.fields?.map((field) => field.attribute).join(',') === fields.join(',')))
            await queryInterface.addIndex('hr_document_deletion_requests', fields);
    };
    await addIndex(['document_or_folder_id']);
    await addIndex(['requested_by']);
    await addIndex(['reviewed_by']);
    await addIndex(['status']);
    await addIndex(['deletion_type']);
}
exports.up = up;
async function down(queryInterface) {
    await queryInterface.dropTable('hr_document_deletion_requests');
}
exports.down = down;
