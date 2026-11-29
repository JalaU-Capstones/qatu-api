import {
  isActionAllowedForEventType,
  isValidEventType,
  isValidOutcome,
} from '../constants/auditLogEvents.js';
import { sanitizeAuditData } from '../utils/auditSanitizer.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUUID(val) {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

export class AuditEvent {
  constructor({
    id = null,
    actor_id = null,
    event_type = null,
    action,
    entity_type,
    entity_id = null,
    outcome = null,
    changes = {},
    request_id = null,
    created_at = new Date(),
  } = {}) {
    if (!action || typeof action !== 'string' || action.trim() === '') {
      throw new Error('AuditEvent action is required');
    }
    if (!entity_type || typeof entity_type !== 'string' || entity_type.trim() === '') {
      throw new Error('AuditEvent entity_type is required');
    }
    if (entity_type.length > 64) {
      throw new Error('AuditEvent entity_type must not exceed 64 characters');
    }

    if (actor_id !== null && actor_id !== undefined && !isValidUUID(actor_id)) {
      throw new Error('AuditEvent actor_id must be a valid UUID');
    }

    if (entity_id !== null && entity_id !== undefined && !isValidUUID(entity_id)) {
      throw new Error('AuditEvent entity_id must be a valid UUID');
    }

    if (event_type !== null && event_type !== undefined) {
      if (!isValidEventType(event_type)) {
        throw new Error(`Invalid AuditEvent event_type: ${event_type}`);
      }
      if (!isActionAllowedForEventType(event_type, action)) {
        throw new Error(`Action "${action}" is not allowed for event_type "${event_type}"`);
      }
    }

    if (outcome !== null && outcome !== undefined && !isValidOutcome(outcome)) {
      throw new Error(`Invalid AuditEvent outcome: ${outcome}`);
    }

    this.id = id !== null && id !== undefined ? Number(id) : null;
    this.actor_id = actor_id ?? null;
    this.event_type = event_type ?? null;
    this.action = action.trim();
    this.entity_type = entity_type.trim();
    this.entity_id = entity_id ?? null;
    this.outcome = outcome ?? null;
    this.changes = sanitizeAuditData(changes && typeof changes === 'object' ? changes : {});
    this.request_id = request_id ? String(request_id).trim() : null;
    this.created_at = created_at instanceof Date ? created_at : new Date(created_at);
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
      request_id: this.request_id,
      created_at: this.created_at instanceof Date ? this.created_at.toISOString() : this.created_at,
    };
  }
}
