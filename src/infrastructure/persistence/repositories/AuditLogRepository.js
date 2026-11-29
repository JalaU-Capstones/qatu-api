import { QueryTypes } from 'sequelize';
import { AuditEvent } from '../../../domain/entities/AuditEvent.js';
import { IAuditLogRepository } from '../../../domain/repositories/IAuditLogRepository.js';
import { sequelize as defaultSequelize } from '../../config/sequelize.js';

export class AuditLogRepository extends IAuditLogRepository {
  /**
   * @param {Object} [options]
   * @param {import('sequelize').Sequelize} [options.db=defaultSequelize]
   */
  constructor({ db = defaultSequelize } = {}) {
    super();
    this.db = db;
  }

  /**
   * Maps a database row to a domain AuditEvent entity.
   *
   * @param {Object} row
   * @returns {AuditEvent|null}
   */
  toDomain(row) {
    if (!row) return null;

    let changes = row.changes;
    if (typeof changes === 'string') {
      try {
        changes = JSON.parse(changes);
      } catch {
        changes = {};
      }
    }

    return new AuditEvent({
      id: row.id,
      actor_id: row.actor_id ?? null,
      event_type: row.event_type ?? null,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id ?? null,
      outcome: row.outcome ?? null,
      changes: changes ?? {},
      request_id: row.request_id ?? null,
      created_at: row.created_at,
    });
  }

  /**
   * Appends an audit event in the database, participating in an optional transaction.
   *
   * @param {AuditEvent} auditEvent
   * @param {Object} [options]
   * @param {import('sequelize').Transaction} [options.transaction]
   * @returns {Promise<AuditEvent>}
   */
  async append(auditEvent, { transaction } = {}) {
    const rawChanges =
      typeof auditEvent.changes === 'object' && auditEvent.changes !== null
        ? JSON.stringify(auditEvent.changes)
        : '{}';

    const rows = await this.db.query(
      `INSERT INTO public.audit_logs (
         actor_id,
         event_type,
         action,
         entity_type,
         entity_id,
         outcome,
         changes,
         request_id,
         created_at
       ) VALUES (
         :actor_id,
         :event_type,
         :action,
         :entity_type,
         :entity_id,
         :outcome,
         CAST(:changes AS jsonb),
         :request_id,
         COALESCE(:created_at, NOW())
       )
       RETURNING id, actor_id, event_type, action, entity_type, entity_id, outcome, changes, request_id, created_at`,
      {
        replacements: {
          actor_id: auditEvent.actor_id ?? null,
          event_type: auditEvent.event_type ?? null,
          action: auditEvent.action,
          entity_type: auditEvent.entity_type,
          entity_id: auditEvent.entity_id ?? null,
          outcome: auditEvent.outcome ?? null,
          changes: rawChanges,
          request_id: auditEvent.request_id ?? null,
          created_at: auditEvent.created_at ? new Date(auditEvent.created_at).toISOString() : null,
        },
        type: QueryTypes.SELECT,
        ...(transaction ? { transaction } : {}),
      }
    );

    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) {
      throw new Error('Failed to insert audit log: no row returned');
    }

    return this.toDomain(row);
  }

  /**
   * Queries paginated audit logs matching the given criteria.
   *
   * @param {Object} [filters]
   * @param {string} [filters.actor_id]
   * @param {string} [filters.event_type]
   * @param {string} [filters.action]
   * @param {string} [filters.entity_type]
   * @param {string} [filters.entity_id]
   * @param {string} [filters.from]
   * @param {string} [filters.to]
   * @param {Object} [pagination]
   * @param {number} [pagination.page=1]
   * @param {number} [pagination.per_page=20]
   * @returns {Promise<{ items: AuditEvent[], total: number }>}
   */
  async findAll(filters = {}, { page = 1, per_page = 20 } = {}) {
    const pageNumber = Math.max(1, Number(page) || 1);
    const limitNumber = Math.min(100, Math.max(1, Number(per_page) || 20));
    const offsetNumber = (pageNumber - 1) * limitNumber;

    const conditions = ['1=1'];
    const replacements = {
      limit: limitNumber,
      offset: offsetNumber,
    };

    if (filters.actor_id) {
      conditions.push('al.actor_id = :actor_id');
      replacements.actor_id = filters.actor_id;
    }

    if (filters.event_type) {
      conditions.push('al.event_type = :event_type');
      replacements.event_type = filters.event_type;
    }

    if (filters.action) {
      conditions.push('al.action = :action');
      replacements.action = filters.action;
    }

    if (filters.entity_type) {
      conditions.push('al.entity_type = :entity_type');
      replacements.entity_type = filters.entity_type;
    }

    if (filters.entity_id) {
      conditions.push('al.entity_id = :entity_id');
      replacements.entity_id = filters.entity_id;
    }

    if (filters.from) {
      conditions.push('al.created_at >= :from');
      replacements.from = filters.from;
    }

    if (filters.to) {
      conditions.push('al.created_at < :to');
      replacements.to = filters.to;
    }

    const whereClause = conditions.join(' AND ');

    const [countResult, rowsResult] = await Promise.all([
      this.db.query(
        `SELECT COUNT(*) AS total
         FROM public.audit_logs al
         WHERE ${whereClause}`,
        {
          replacements,
          type: QueryTypes.SELECT,
        }
      ),
      this.db.query(
        `SELECT al.id, al.actor_id, al.event_type, al.action, al.entity_type,
                al.entity_id, al.outcome, al.changes, al.request_id, al.created_at
         FROM public.audit_logs al
         WHERE ${whereClause}
         ORDER BY al.created_at DESC, al.id DESC
         LIMIT :limit OFFSET :offset`,
        {
          replacements,
          type: QueryTypes.SELECT,
        }
      ),
    ]);

    const countRows = Array.isArray(countResult) ? countResult : [];
    const total = Number(countRows[0]?.total ?? 0);
    const rows = Array.isArray(rowsResult) ? rowsResult : [];

    return {
      items: rows.map((r) => this.toDomain(r)),
      total,
    };
  }
}
