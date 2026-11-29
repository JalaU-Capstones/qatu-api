export class AuditLogEntryDTO {
  /**
   * @param {import('../../domain/entities/AuditEvent.js').AuditEvent} auditEvent
   */
  constructor(auditEvent) {
    if (!auditEvent) {
      throw new Error('AuditEvent is required');
    }

    const createdAtDate =
      auditEvent.created_at instanceof Date
        ? auditEvent.created_at
        : new Date(auditEvent.created_at);

    this.id = Number(auditEvent.id);
    this.actor_id = auditEvent.actor_id ?? null;
    this.event_type = auditEvent.event_type ?? null;
    this.action = auditEvent.action;
    this.entity_type = auditEvent.entity_type;
    this.entity_id = auditEvent.entity_id ?? null;
    this.outcome = auditEvent.outcome ?? null;
    this.changes =
      auditEvent.changes && typeof auditEvent.changes === 'object' ? auditEvent.changes : {};
    this.created_at = createdAtDate.toISOString();
  }

  static fromEntity(auditEvent) {
    return new AuditLogEntryDTO(auditEvent).toJSON();
  }

  toJSON() {
    return {
      id: this.id,
      actor_id: this.actor_id,
      event_type: this.event_type,
      action: this.action,
      entity_type: this.entity_type,
      entity_id: this.entity_id,
      outcome: this.outcome,
      changes: this.changes,
      created_at: this.created_at,
    };
  }
}
