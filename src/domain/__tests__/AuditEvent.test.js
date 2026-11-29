import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_EVENT_TYPES, AUDIT_OUTCOMES } from '../constants/auditLogEvents.js';
import { AuditEvent } from '../entities/AuditEvent.js';

describe('AuditEvent entity', () => {
  const VALID_ACTOR_ID = '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6';
  const VALID_ENTITY_ID = '9449d950-d514-44da-a50f-132da5160001';

  it('instantiates successfully with all valid fields', () => {
    const event = new AuditEvent({
      id: 101,
      actor_id: VALID_ACTOR_ID,
      event_type: AUDIT_EVENT_TYPES.BUSINESS_STATE,
      action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
      entity_type: 'order',
      entity_id: VALID_ENTITY_ID,
      outcome: AUDIT_OUTCOMES.SUCCESS,
      changes: { status: { from: 'pending', to: 'confirmed' } },
      request_id: 'req-12345',
      created_at: new Date('2026-11-29T18:35:12.000Z'),
    });

    expect(event.id).toBe(101);
    expect(event.actor_id).toBe(VALID_ACTOR_ID);
    expect(event.event_type).toBe('business.state');
    expect(event.action).toBe('order.status.changed');
    expect(event.entity_type).toBe('order');
    expect(event.entity_id).toBe(VALID_ENTITY_ID);
    expect(event.outcome).toBe('success');
    expect(event.changes).toEqual({ status: { from: 'pending', to: 'confirmed' } });
    expect(event.request_id).toBe('req-12345');
    expect(event.created_at.toISOString()).toBe('2026-11-29T18:35:12.000Z');
  });

  it('allows nullable actor_id for unauthenticated security events', () => {
    const event = new AuditEvent({
      action: AUDIT_ACTIONS.AUTHENTICATION_FAILED,
      event_type: AUDIT_EVENT_TYPES.SECURITY_AUTHENTICATION,
      entity_type: 'auth_attempt',
      outcome: AUDIT_OUTCOMES.FAILURE,
    });

    expect(event.actor_id).toBeNull();
    expect(event.id).toBeNull();
  });

  it('sanitizes changes and removes secrets on instantiation', () => {
    const event = new AuditEvent({
      action: AUDIT_ACTIONS.ACCOUNT_SECURITY_CHANGED,
      event_type: AUDIT_EVENT_TYPES.SECURITY_ACCOUNT,
      entity_type: 'account',
      changes: {
        password: 'plain_password',
        token: 'secret_token',
        email: 'user@example.com',
        ip_address: '192.168.1.1',
      },
    });

    expect(event.changes.password).toBe('[REDACTED]');
    expect(event.changes.token).toBe('[REDACTED]');
    expect(event.changes.email).toBe('user@example.com');
    expect(event.changes.ip_address).toBeUndefined(); // Banned metadata omitted
  });

  it('throws when action is missing or empty', () => {
    expect(
      () =>
        new AuditEvent({
          entity_type: 'order',
        })
    ).toThrow('AuditEvent action is required');

    expect(
      () =>
        new AuditEvent({
          action: '   ',
          entity_type: 'order',
        })
    ).toThrow('AuditEvent action is required');
  });

  it('throws when entity_type is missing or exceeds 64 characters', () => {
    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
        })
    ).toThrow('AuditEvent entity_type is required');

    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          entity_type: 'a'.repeat(65),
        })
    ).toThrow('AuditEvent entity_type must not exceed 64 characters');
  });

  it('throws when actor_id or entity_id is not a valid UUID', () => {
    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          entity_type: 'order',
          actor_id: 'not-a-uuid',
        })
    ).toThrow('AuditEvent actor_id must be a valid UUID');

    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          entity_type: 'order',
          entity_id: '12345',
        })
    ).toThrow('AuditEvent entity_id must be a valid UUID');
  });

  it('throws when event_type is not allowed', () => {
    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          entity_type: 'order',
          event_type: 'invalid.category',
        })
    ).toThrow('Invalid AuditEvent event_type: invalid.category');
  });

  it('throws when action does not belong to the given event_type', () => {
    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          entity_type: 'order',
          event_type: AUDIT_EVENT_TYPES.SECURITY_AUTHENTICATION,
        })
    ).toThrow(
      'Action "order.status.changed" is not allowed for event_type "security.authentication"'
    );
  });

  it('throws when outcome is invalid', () => {
    expect(
      () =>
        new AuditEvent({
          action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
          entity_type: 'order',
          outcome: 'unknown_outcome',
        })
    ).toThrow('Invalid AuditEvent outcome: unknown_outcome');
  });

  it('serializes properly to JSON with toJSON()', () => {
    const event = new AuditEvent({
      id: 5,
      actor_id: VALID_ACTOR_ID,
      event_type: AUDIT_EVENT_TYPES.BUSINESS_STATE,
      action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
      entity_type: 'order',
      entity_id: VALID_ENTITY_ID,
      outcome: AUDIT_OUTCOMES.SUCCESS,
      changes: { status: 'delivered' },
      request_id: 'req-999',
      created_at: new Date('2026-11-29T12:00:00.000Z'),
    });

    expect(event.toJSON()).toEqual({
      id: 5,
      actor_id: VALID_ACTOR_ID,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: VALID_ENTITY_ID,
      outcome: 'success',
      changes: { status: 'delivered' },
      request_id: 'req-999',
      created_at: '2026-11-29T12:00:00.000Z',
    });
  });
});
