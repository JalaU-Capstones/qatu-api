/**
 * @interface IAuditLogRepository
 * Persistence port for append-only audit event storage and paginated administrative queries.
 */
export class IAuditLogRepository {
  constructor() {
    if (this.constructor === IAuditLogRepository || new.target === IAuditLogRepository) {
      throw new Error('IAuditLogRepository cannot be instantiated');
    }
  }

  /**
   * Appends an audit event to the authoritative database store.
   *
   * @param {import('../entities/AuditEvent.js').AuditEvent} auditEvent
   * @param {Object} [options]
   * @param {import('sequelize').Transaction} [options.transaction]
   * @returns {Promise<import('../entities/AuditEvent.js').AuditEvent>}
   */
  // eslint-disable-next-line no-unused-vars
  async append(auditEvent, { transaction } = {}) {
    throw new Error('Method not implemented: append');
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
   * @returns {Promise<{ items: import('../entities/AuditEvent.js').AuditEvent[], total: number }>}
   */
  // eslint-disable-next-line no-unused-vars
  async findAll(filters = {}, { page = 1, per_page = 20 } = {}) {
    throw new Error('Method not implemented: findAll');
  }
}
