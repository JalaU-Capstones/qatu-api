import { AUDIT_ACTIONS, AUDIT_EVENT_TYPES } from '../../domain/constants/auditLogEvents.js';
import { isNoiseEvent } from '../../domain/utils/auditSanitizer.js';
import { logger as defaultLogger } from '../../infrastructure/logging/logger.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ADMIN_REPORT_PATHS = new Set([
  '/v1/admin/reports/sales',
  '/v1/admin/reports/users',
  '/v1/admin/reports/products',
]);

function isProductMutationPath(path) {
  const [version, resource, productId, action, imageId, ...extra] = path.split('/').filter(Boolean);
  if (version !== 'v1' || resource !== 'products') return false;
  if (!productId) return true;
  if (!isUuid(productId)) return false;
  if (!action) return true;
  if (action === 'publish' || action === 'unpublish') return !imageId && extra.length === 0;
  if (action === 'images') return imageId ? isUuid(imageId) && extra.length === 0 : true;
  return false;
}

const MUTATION_RULES = [
  {
    method: 'POST',
    path: /^\/v1\/auth\/register$/,
    event_type: AUDIT_EVENT_TYPES.SECURITY_ACCOUNT,
    action: AUDIT_ACTIONS.ACCOUNT_REGISTERED,
    entity_type: 'user',
  },
  {
    method: 'POST',
    path: /^\/v1\/auth\/(?:oauth\/exchange|refresh)$/,
    event_type: AUDIT_EVENT_TYPES.SECURITY_AUTHENTICATION,
    action: AUDIT_ACTIONS.AUTHENTICATION_SUCCEEDED,
    entity_type: 'session',
    authentication: true,
  },
  {
    method: 'PATCH',
    path: /^\/v1\/profiles\/me$/,
    event_type: AUDIT_EVENT_TYPES.SECURITY_ACCOUNT,
    action: AUDIT_ACTIONS.ACCOUNT_PROFILE_UPDATED,
    entity_type: 'profile',
  },
  {
    method: 'POST',
    path: /^\/v1\/profiles\/me\/avatar$/,
    event_type: AUDIT_EVENT_TYPES.SECURITY_ACCOUNT,
    action: AUDIT_ACTIONS.ACCOUNT_AVATAR_UPLOADED,
    entity_type: 'profile',
  },
  {
    method: 'POST',
    path: /^\/v1\/seller-applications$/,
    event_type: AUDIT_EVENT_TYPES.SECURITY_ACCOUNT,
    action: AUDIT_ACTIONS.SELLER_APPLICATION_SUBMITTED,
    entity_type: 'seller_application',
  },
  {
    method: 'PATCH',
    path: /^\/v1\/admin\/seller-applications\/[^/]+$/,
    event_type: AUDIT_EVENT_TYPES.ADMIN_MUTATION,
    action: AUDIT_ACTIONS.ADMIN_RESOURCE_CHANGED,
    entity_type: 'seller_application',
  },
  {
    method: /^(?:POST|PATCH|DELETE)$/,
    // eslint-disable-next-line security/detect-unsafe-regex
    path: /^\/v1\/admin\/categories(?:\/[^/]+)?$/,
    event_type: AUDIT_EVENT_TYPES.ADMIN_MUTATION,
    action: AUDIT_ACTIONS.ADMIN_RESOURCE_CHANGED,
    entity_type: 'category',
  },
  {
    method: /^(?:POST|PATCH|DELETE)$/,
    path: isProductMutationPath,
    event_type: AUDIT_EVENT_TYPES.BUSINESS_STATE,
    action: AUDIT_ACTIONS.BUSINESS_RESOURCE_CHANGED,
    entity_type: 'product',
  },
];

function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function responseEntityId(body) {
  const candidates = [
    body?.data?.id,
    body?.data?.user?.id,
    body?.data?.profile?.id,
    body?.user?.id,
    body?.id,
  ];
  return candidates.find(isUuid) ?? null;
}

function resolveAuditInput(req, statusCode, body) {
  const path = (req.originalUrl || req.path || '').split('?')[0];
  if (isNoiseEvent({ path, method: req.method })) return null;

  if (req.method === 'GET' && ADMIN_REPORT_PATHS.has(path) && statusCode < 400) {
    return {
      actor_id: isUuid(req.user?.id) ? req.user.id : null,
      event_type: AUDIT_EVENT_TYPES.ADMIN_EXPORT,
      action: AUDIT_ACTIONS.ADMIN_DATA_EXPORTED,
      entity_type: 'admin_report',
      outcome: 'success',
      changes: { method: req.method, route: path, status_code: statusCode },
      request_id: req.headers?.['x-request-id'] ?? null,
    };
  }

  const rule = MUTATION_RULES.find((candidate) => {
    const methodMatches =
      typeof candidate.method === 'string'
        ? candidate.method === req.method
        : candidate.method.test(req.method);
    const pathMatches =
      typeof candidate.path === 'function' ? candidate.path(path) : candidate.path.test(path);
    return methodMatches && pathMatches;
  });
  if (!rule || (!rule.authentication && statusCode >= 400)) return null;

  const pathIds = path.split('/').filter(isUuid);
  const entityId =
    (req.params && Object.values(req.params).find(isUuid)) ||
    (rule.entity_type === 'product' ? pathIds[0] : pathIds.at(-1)) ||
    responseEntityId(body) ||
    null;
  const changes = {
    method: req.method,
    route: path,
    status_code: statusCode,
  };
  if (typeof req.body?.status === 'string') {
    changes.status = req.body.status;
  }

  return {
    actor_id: isUuid(req.user?.id) ? req.user.id : responseEntityId(body),
    event_type: rule.event_type,
    action:
      rule.authentication && statusCode >= 400 ? AUDIT_ACTIONS.AUTHENTICATION_FAILED : rule.action,
    entity_type: rule.entity_type,
    entity_id: entityId,
    outcome: statusCode >= 400 ? 'failure' : 'success',
    changes,
    request_id: req.headers?.['x-request-id'] ?? null,
  };
}

/**
 * Records allowlisted mutations once the operation has completed successfully.
 * The database append is awaited before sending the response; audit failures are
 * logged and do not turn an already-completed business operation into a failure.
 */
export function auditEventMiddleware({ recordAuditEventUseCase, logger = defaultLogger } = {}) {
  if (!recordAuditEventUseCase) {
    throw new Error('recordAuditEventUseCase is required');
  }

  return (req, res, next) => {
    let auditStarted = false;
    const json = res.json;
    const send = res.send;

    const sendAfterAudit = (originalSend, body) => {
      if (auditStarted) return originalSend.call(res, body);
      const eventInput = resolveAuditInput(req, res.statusCode, body);
      if (!eventInput) return originalSend.call(res, body);

      auditStarted = true;
      recordAuditEventUseCase
        .execute(eventInput)
        .catch((error) => {
          logger.error(
            { err: error, action: eventInput.action, route: eventInput.changes.route },
            'Audit database write failed'
          );
        })
        .finally(() => originalSend.call(res, body));
      return res;
    };

    res.json = function auditedJson(body) {
      return sendAfterAudit(json, body);
    };
    res.send = function auditedSend(body) {
      return sendAfterAudit(send, body);
    };

    return next();
  };
}
