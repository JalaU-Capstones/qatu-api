/**
 * @interface IAuditFileSink
 * Application port for outputting sanitized audit events to a structured file stream.
 */
export class IAuditFileSink {
  /**
   * Writes a sanitized audit event to the file sink.
   *
   * @param {import('../../domain/entities/AuditEvent.js').AuditEvent} auditEvent
   * @returns {Promise<void>}
   */
  // eslint-disable-next-line no-unused-vars
  async write(auditEvent) {
    throw new Error('Method not implemented: write');
  }
}
