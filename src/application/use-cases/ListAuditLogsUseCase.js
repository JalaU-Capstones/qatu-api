import { AuditLogEntryDTO } from '../dtos/AuditLogEntryDTO.js';

export class ListAuditLogsUseCase {
  /**
   * @param {Object} options
   * @param {import('../../domain/repositories/IAuditLogRepository.js').IAuditLogRepository} options.auditLogRepository
   */
  constructor({ auditLogRepository } = {}) {
    if (!auditLogRepository) {
      throw new Error('auditLogRepository is required');
    }
    this.auditLogRepository = auditLogRepository;
  }

  /**
   * Lists paginated audit logs based on allowlisted filters.
   *
   * @param {Object} [query]
   * @param {string} [query.actor_id]
   * @param {string} [query.event_type]
   * @param {string} [query.action]
   * @param {string} [query.entity_type]
   * @param {string} [query.entity_id]
   * @param {string} [query.from]
   * @param {string} [query.to]
   * @param {number|string} [query.page=1]
   * @param {number|string} [query.per_page=20]
   * @returns {Promise<{ data: Object[], meta: Object }>}
   */
  async execute(query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.per_page) || 20));

    const filters = {};
    if (query.actor_id) filters.actor_id = query.actor_id;
    if (query.event_type) filters.event_type = query.event_type;
    if (query.action) filters.action = query.action;
    if (query.entity_type) filters.entity_type = query.entity_type;
    if (query.entity_id) filters.entity_id = query.entity_id;
    if (query.from) filters.from = query.from;
    if (query.to) filters.to = query.to;

    const { items, total } = await this.auditLogRepository.findAll(filters, {
      page,
      per_page: perPage,
    });

    const totalPages = total === 0 ? 0 : Math.ceil(total / perPage);

    return {
      data: items.map((item) => AuditLogEntryDTO.fromEntity(item)),
      meta: {
        page,
        per_page: perPage,
        total,
        total_pages: totalPages,
        timestamp: new Date().toISOString(),
      },
    };
  }
}
