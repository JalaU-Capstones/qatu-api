import { AuditEvent } from '../../domain/entities/AuditEvent.js';
import { isAuditableEvent, isNoiseEvent } from '../../domain/utils/auditSanitizer.js';
import { logger as defaultLogger } from '../../infrastructure/logging/logger.js';

export class RecordAuditEventUseCase {
  /**
   * @param {Object} options
   * @param {import('../../domain/repositories/IAuditLogRepository.js').IAuditLogRepository} options.auditLogRepository
   * @param {import('../ports/IAuditFileSink.js').IAuditFileSink} [options.auditFileSink]
   * @param {Object} [options.logger]
   */
  constructor({ auditLogRepository, auditFileSink, logger = defaultLogger } = {}) {
    if (!auditLogRepository) {
      throw new Error('auditLogRepository is required');
    }
    this.auditLogRepository = auditLogRepository;
    this.auditFileSink = auditFileSink;
    this.logger = logger;
  }

  /**
   * Records an audit event across authoritative DB and operational file sink.
   *
   * @param {Object|AuditEvent} input
   * @param {Object} [options]
   * @param {import('sequelize').Transaction} [options.transaction]
   * @returns {Promise<AuditEvent|null>}
   */
  async execute(input, { transaction } = {}) {
    const rawAction = input?.action;
    const rawEventType = input?.event_type;
    const rawOutcome = input?.outcome;

    if (isNoiseEvent({ action: rawAction })) {
      return null;
    }

    if (!isAuditableEvent({ event_type: rawEventType, action: rawAction, outcome: rawOutcome })) {
      return null;
    }

    const auditEvent = input instanceof AuditEvent ? input : new AuditEvent(input);

    // 1. Authoritative DB sink write.
    // If inside a transaction, this participates in it. If DB insert fails, it throws and triggers rollback.
    const persisted = await this.auditLogRepository.append(auditEvent, { transaction });

    // 2. Operational file sink write.
    // Emitted only after DB transaction commits (or immediately if no transaction).
    const emitToFileSink = async () => {
      if (!this.auditFileSink) return;
      try {
        await this.auditFileSink.write(persisted);
      } catch (sinkError) {
        this.logger.error(
          {
            err: sinkError,
            eventId: persisted.id,
            action: persisted.action,
          },
          'Audit file sink write failed'
        );
      }
    };

    if (transaction && typeof transaction.afterCommit === 'function') {
      transaction.afterCommit(() => {
        void emitToFileSink();
      });
    } else {
      void emitToFileSink();
    }

    return persisted;
  }
}
