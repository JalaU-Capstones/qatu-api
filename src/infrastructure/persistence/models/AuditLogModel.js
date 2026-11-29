import { DataTypes } from 'sequelize';
import { sequelize as defaultSequelize } from '../../config/sequelize.js';

export function defineAuditLogModel(sequelize = defaultSequelize) {
  return sequelize.define(
    'AuditLog',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      actor_id: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      event_type: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      action: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      entity_type: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      entity_id: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      outcome: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      changes: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      request_id: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      ip_address: {
        type: DataTypes.INET,
        allowNull: true,
      },
      user_agent: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: 'audit_logs',
      underscored: true,
      timestamps: false,
    }
  );
}

export const AuditLogModel = defineAuditLogModel();
