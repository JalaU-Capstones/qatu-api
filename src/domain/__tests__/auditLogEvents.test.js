import { describe, expect, it } from 'vitest';
import {
  ALLOWED_ACTIONS,
  ALLOWED_EVENT_TYPES,
  ALLOWED_OUTCOMES,
  AUDIT_ACTIONS,
  AUDIT_EVENT_CATALOG,
  AUDIT_EVENT_TYPES,
  AUDIT_OUTCOMES,
  isActionAllowedForEventType,
  isValidAction,
  isValidEventType,
  isValidOutcome,
} from '../constants/auditLogEvents.js';

describe('auditLogEvents constants and helpers', () => {
  it('defines all required event types matching the SP-30/ADR-031 catalog', () => {
    expect(ALLOWED_EVENT_TYPES).toEqual([
      'security.authentication',
      'security.authorization',
      'security.account',
      'business.state',
      'admin.mutation',
      'admin.export',
    ]);
  });

  it('defines all required action codes matching the catalog', () => {
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.AUTHENTICATION_SUCCEEDED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.AUTHENTICATION_FAILED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ROLE_ASSIGNED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ROLE_REVOKED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.AUTHORIZATION_DENIED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ACCOUNT_STATUS_CHANGED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ACCOUNT_SECURITY_CHANGED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ORDER_STATUS_CHANGED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.PAYMENT_STATUS_CHANGED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ADMIN_RESOURCE_CHANGED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ADMIN_DATA_EXPORTED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ACCOUNT_REGISTERED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ACCOUNT_PROFILE_UPDATED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ACCOUNT_AVATAR_UPLOADED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.SELLER_APPLICATION_SUBMITTED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.BUSINESS_RESOURCE_CHANGED);
    expect(ALLOWED_ACTIONS).toContain(AUDIT_ACTIONS.ORDER_CREATED);
  });

  it('defines all outcomes matching the catalog', () => {
    expect(AUDIT_OUTCOMES.SUCCESS).toBe('success');
    expect(ALLOWED_OUTCOMES).toEqual(['success', 'failure', 'denied']);
  });

  it('exposes the audit event catalog dictionary', () => {
    expect(AUDIT_EVENT_CATALOG[AUDIT_EVENT_TYPES.BUSINESS_STATE]).toContain(
      AUDIT_ACTIONS.ORDER_STATUS_CHANGED
    );
  });

  it('validates event types with isValidEventType', () => {
    expect(isValidEventType('security.authentication')).toBe(true);
    expect(isValidEventType('business.state')).toBe(true);
    expect(isValidEventType('unknown.event')).toBe(false);
    expect(isValidEventType(null)).toBe(false);
    expect(isValidEventType(123)).toBe(false);
  });

  it('validates actions with isValidAction', () => {
    expect(isValidAction('order.status.changed')).toBe(true);
    expect(isValidAction('authentication.succeeded')).toBe(true);
    expect(isValidAction('random.action')).toBe(false);
  });

  it('validates outcomes with isValidOutcome', () => {
    expect(isValidOutcome('success')).toBe(true);
    expect(isValidOutcome('failure')).toBe(true);
    expect(isValidOutcome('denied')).toBe(true);
    expect(isValidOutcome('pending')).toBe(false);
  });

  it('correctly maps allowed actions for each event type', () => {
    expect(
      isActionAllowedForEventType(
        AUDIT_EVENT_TYPES.SECURITY_AUTHENTICATION,
        AUDIT_ACTIONS.AUTHENTICATION_SUCCEEDED
      )
    ).toBe(true);

    expect(
      isActionAllowedForEventType(
        AUDIT_EVENT_TYPES.BUSINESS_STATE,
        AUDIT_ACTIONS.ORDER_STATUS_CHANGED
      )
    ).toBe(true);

    // Mismatched event type and action
    expect(
      isActionAllowedForEventType(
        AUDIT_EVENT_TYPES.SECURITY_AUTHENTICATION,
        AUDIT_ACTIONS.ORDER_STATUS_CHANGED
      )
    ).toBe(false);

    // Invalid event type or action
    expect(isActionAllowedForEventType('invalid', 'order.status.changed')).toBe(false);
    expect(isActionAllowedForEventType(AUDIT_EVENT_TYPES.BUSINESS_STATE, 'invalid')).toBe(false);
  });
});
