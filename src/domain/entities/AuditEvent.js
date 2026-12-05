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

function validateIdentity(value, field) {
  if (value !== null && value !== undefined && !isValidUUID(value)) {
    throw new Error(`AuditEvent ${field} must be a valid UUID`);
  }
}

function validateEventCatalog(eventType, action) {
  if (eventType === null || eventType === undefined) return;
  if (!isValidEventType(eventType)) {
    throw new Error(`Invalid AuditEvent event_type: ${eventType}`);
  }
  if (!isActionAllowedForEventType(eventType, action)) {
    throw new Error(`Action "${action}" is not allowed for event_type "${eventType}"`);
  }
}

function validateRequiredText(value, field) {
  if (!value || typeof value !== 'string' || value.trim() === '') {
    throw new Error(`AuditEvent ${field} is required`);
  }
}

function validateAuditEvent({ actor_id, entity_id, entity_type, event_type, action, outcome }) {
  validateRequiredText(action, 'action');
  validateRequiredText(entity_type, 'entity_type');
  if (entity_type.length > 64) {
    throw new Error('AuditEvent entity_type must not exceed 64 characters');
  }
  validateIdentity(actor_id, 'actor_id');
  validateIdentity(entity_id, 'entity_id');
  validateEventCatalog(event_type, action);
  if (outcome !== null && outcome !== undefined && !isValidOutcome(outcome)) {
    throw new Error(`Invalid AuditEvent outcome: ${outcome}`);
  }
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
    validateAuditEvent({ actor_id, entity_id, entity_type, event_type, action, outcome });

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
