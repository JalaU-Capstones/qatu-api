import { describe, expect, it } from 'vitest';
import {
  isAuditableEvent,
  isNoiseEvent,
  isOmittedSystemKey,
  isSensitiveKey,
  isSensitiveValue,
  sanitizeAuditData,
} from '../utils/auditSanitizer.js';

describe('auditSanitizer', () => {
  describe('isSensitiveKey', () => {
    it('detects sensitive keys case-insensitively', () => {
      expect(isSensitiveKey('password')).toBe(true);
      expect(isSensitiveKey('current_password')).toBe(true);
      expect(isSensitiveKey('TOKEN')).toBe(true);
      expect(isSensitiveKey('access_token')).toBe(true);
      expect(isSensitiveKey('refresh_token')).toBe(true);
      expect(isSensitiveKey('client_secret')).toBe(true);
      expect(isSensitiveKey('cookie')).toBe(true);
      expect(isSensitiveKey('authorization')).toBe(true);
      expect(isSensitiveKey('credit_card')).toBe(true);
      expect(isSensitiveKey('card_number')).toBe(true);
      expect(isSensitiveKey('cvv')).toBe(true);
      expect(isSensitiveKey('api_key')).toBe(true);
      expect(isSensitiveKey('jwt')).toBe(true);
    });

    it('returns false for non-sensitive keys', () => {
      expect(isSensitiveKey('username')).toBe(false);
      expect(isSensitiveKey('email')).toBe(false);
      expect(isSensitiveKey('status')).toBe(false);
      expect(isSensitiveKey('total')).toBe(false);
      expect(isSensitiveKey(null)).toBe(false);
    });
  });

  describe('isOmittedSystemKey', () => {
    it('identifies system and high-privacy network metadata keys', () => {
      expect(isOmittedSystemKey('ip_address')).toBe(true);
      expect(isOmittedSystemKey('user_agent')).toBe(true);
      expect(isOmittedSystemKey('remote_addr')).toBe(true);
      expect(isOmittedSystemKey('role')).toBe(false);
    });
  });

  describe('isSensitiveValue', () => {
    it('identifies JWT strings and Bearer tokens', () => {
      expect(
        isSensitiveValue(
          'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.doNotLeak'
        )
      ).toBe(true);
      expect(isSensitiveValue('Bearer some-random-bearer-token')).toBe(true);
      expect(isSensitiveValue('regular string')).toBe(false);
      expect(isSensitiveValue(12345)).toBe(false);
    });
  });

  describe('sanitizeAuditData', () => {
    it('recursively redacts sensitive keys and removes omitted system keys', () => {
      const input = {
        user: {
          username: 'buyer1',
          password: 'superSecretPassword',
          session: {
            token: 'session_token_xyz',
            created: '2026-11-29',
          },
        },
        payment: {
          card_number: '4111222233334444',
          cvv: '123',
          amount: 50.0,
        },
        network: {
          ip_address: '10.0.0.1',
          user_agent: 'Mozilla/5.0',
        },
        notes: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzIjoxfQ.secretSig',
      };

      const result = sanitizeAuditData(input);

      expect(result.user.username).toBe('buyer1');
      expect(result.user.password).toBe('[REDACTED]');
      expect(result.user.session.token).toBe('[REDACTED]');
      expect(result.user.session.created).toBe('2026-11-29');
      expect(result.payment.card_number).toBe('[REDACTED]');
      expect(result.payment.cvv).toBe('[REDACTED]');
      expect(result.payment.amount).toBe(50.0);
      expect(result.network.ip_address).toBeUndefined();
      expect(result.network.user_agent).toBeUndefined();
      expect(result.notes).toBe('[REDACTED]');
    });

    it('handles arrays and primitives properly', () => {
      expect(sanitizeAuditData(null)).toBeNull();
      expect(sanitizeAuditData(undefined)).toBeUndefined();
      expect(sanitizeAuditData(42)).toBe(42);
      expect(sanitizeAuditData([{ password: 'secret' }, { name: 'safe' }])).toEqual([
        { password: '[REDACTED]' },
        { name: 'safe' },
      ]);
    });

    it('preserves __proto__ as data without changing the sanitized object prototype', () => {
      const input = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"name":"safe"}}');
      const result = sanitizeAuditData(input);

      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(Object.hasOwn(result, '__proto__')).toBe(true);
      expect(result.__proto__).toEqual({ polluted: true });
      expect({}.polluted).toBeUndefined();
    });
  });

  describe('isAuditableEvent', () => {
    it('accepts allowlisted event catalog combinations', () => {
      expect(
        isAuditableEvent({
          event_type: 'security.authentication',
          action: 'authentication.succeeded',
          outcome: 'success',
        })
      ).toBe(true);

      expect(
        isAuditableEvent({
          event_type: 'business.state',
          action: 'order.status.changed',
          outcome: 'success',
        })
      ).toBe(true);
    });

    it('rejects mismatched or uncatalogued events and outcomes', () => {
      expect(
        isAuditableEvent({
          event_type: 'security.authentication',
          action: 'order.status.changed',
        })
      ).toBe(false);

      expect(
        isAuditableEvent({
          event_type: 'unapproved.category',
          action: 'do.something',
        })
      ).toBe(false);

      expect(
        isAuditableEvent({
          event_type: 'business.state',
          action: 'order.status.changed',
          outcome: 'invalid_outcome',
        })
      ).toBe(false);
    });
  });

  describe('isNoiseEvent', () => {
    it('identifies health, readiness, and metrics endpoints as noise', () => {
      expect(isNoiseEvent({ path: '/health', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/ready', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/live', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/metrics', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ action: 'health.check' })).toBe(true);
    });

    it('identifies static assets as noise', () => {
      expect(isNoiseEvent({ path: '/images/logo.png', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/assets/app.js', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/style.css', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/favicon.ico', method: 'GET' })).toBe(true);
    });

    it('identifies routine read requests as noise', () => {
      expect(isNoiseEvent({ path: '/v1/products', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/v1/products/12345', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/v1/categories', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/v1/cart', method: 'GET' })).toBe(true);
      expect(isNoiseEvent({ path: '/v1/notifications', method: 'GET' })).toBe(true);
    });

    it('returns false for mutating or sensitive actions', () => {
      expect(isNoiseEvent({ path: '/v1/orders', method: 'POST' })).toBe(false);
      expect(isNoiseEvent({ path: '/v1/admin/audit-logs', method: 'GET' })).toBe(false);
      expect(isNoiseEvent({ action: 'order.status.changed' })).toBe(false);
    });
  });
});
