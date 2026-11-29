import { isActionAllowedForEventType, isValidOutcome } from '../constants/auditLogEvents.js';

const SENSITIVE_KEY_PATTERNS = [
  /pass(word)?/i,
  /token/i,
  /secret/i,
  /cookie/i,
  /auth(orization)?/i,
  /credit[-_]?card/i,
  /card[-_]?number/i,
  /cvv/i,
  /cvc/i,
  /pan/i,
  /pin/i,
  /jwt/i,
  /api[-_]?key/i,
  /private[-_]?key/i,
  /session[-_]?(id|token|key)/i,
];

const OMITTED_SYSTEM_KEYS = [/ip[-_]?address/i, /user[-_]?agent/i, /remote[-_]?addr/i];

const JWT_PATTERN = /^ey[A-Za-z0-9_-]+\.ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const BEARER_PATTERN = /^Bearer\s+.+$/i;

/**
 * Checks whether a key is sensitive and must be redacted.
 *
 * @param {string} key
 * @returns {boolean}
 */
export function isSensitiveKey(key) {
  if (typeof key !== 'string') return false;
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * Checks whether a key is a system or personal metadata key that should be omitted by default.
 *
 * @param {string} key
 * @returns {boolean}
 */
export function isOmittedSystemKey(key) {
  if (typeof key !== 'string') return false;
  return OMITTED_SYSTEM_KEYS.some((pattern) => pattern.test(key));
}

/**
 * Checks whether a string value appears to contain raw credentials or tokens.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSensitiveValue(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return JWT_PATTERN.test(trimmed) || BEARER_PATTERN.test(trimmed);
}

/**
 * Deeply sanitizes an object or value, redacting secrets and omitting banned metadata.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
export function sanitizeAuditData(value) {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    if (isSensitiveValue(value)) {
      return '[REDACTED]';
    }
    return value;
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditData(item));
  }

  const sanitized = {};
  for (const [key, val] of Object.entries(value)) {
    if (isOmittedSystemKey(key)) {
      continue;
    }
    if (isSensitiveKey(key)) {
      // eslint-disable-next-line security/detect-object-injection
      sanitized[key] = '[REDACTED]';
    } else {
      // eslint-disable-next-line security/detect-object-injection
      sanitized[key] = sanitizeAuditData(val);
    }
  }

  return sanitized;
}

/**
 * Verifies if an event matches the allowlisted event catalog.
 *
 * @param {{ event_type: string, action: string, outcome?: string }} event
 * @returns {boolean}
 */
export function isAuditableEvent({ event_type, action, outcome } = {}) {
  if (!isActionAllowedForEventType(event_type, action)) {
    return false;
  }
  if (outcome !== undefined && outcome !== null && !isValidOutcome(outcome)) {
    return false;
  }
  return true;
}

/**
 * Identifies high-volume or operational noise requests that must NEVER be recorded in audit logs.
 *
 * @param {Object} [options]
 * @param {string} [options.path]
 * @param {string} [options.method]
 * @param {string} [options.action]
 * @returns {boolean}
 */
export function isNoiseEvent({ path, method, action } = {}) {
  if (typeof action === 'string') {
    const lowerAction = action.toLowerCase();
    if (
      lowerAction.includes('health') ||
      lowerAction.includes('metrics') ||
      lowerAction.includes('telemetry')
    ) {
      return true;
    }
  }

  if (typeof path === 'string') {
    const cleanPath = path.split('?')[0].toLowerCase();

    // Health, readiness, liveness probes
    if (
      cleanPath === '/health' ||
      cleanPath === '/ready' ||
      cleanPath === '/live' ||
      cleanPath === '/metrics'
    ) {
      return true;
    }

    // Static assets
    if (
      /\.(png|jpg|jpeg|gif|svg|ico|css|js|map|woff|woff2|ttf|eot)$/i.test(cleanPath) ||
      cleanPath.startsWith('/static/') ||
      cleanPath.startsWith('/assets/') ||
      cleanPath.startsWith('/favicon')
    ) {
      return true;
    }

    // Routine reads, polling
    const upperMethod = (method || '').toUpperCase();
    if (upperMethod === 'GET') {
      if (
        cleanPath.startsWith('/v1/products') ||
        cleanPath.startsWith('/v1/categories') ||
        cleanPath === '/v1/cart' ||
        cleanPath.startsWith('/v1/notifications')
      ) {
        return true;
      }
    }
  }

  return false;
}
