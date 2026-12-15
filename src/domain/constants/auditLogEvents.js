export const AUDIT_EVENT_TYPES = Object.freeze({
  SECURITY_AUTHENTICATION: 'security.authentication',
  SECURITY_AUTHORIZATION: 'security.authorization',
  SECURITY_ACCOUNT: 'security.account',
  BUSINESS_STATE: 'business.state',
  ADMIN_MUTATION: 'admin.mutation',
  ADMIN_EXPORT: 'admin.export',
});

export const AUDIT_ACTIONS = Object.freeze({
  AUTHENTICATION_SUCCEEDED: 'authentication.succeeded',
  AUTHENTICATION_FAILED: 'authentication.failed',
  ROLE_ASSIGNED: 'role.assigned',
  ROLE_REVOKED: 'role.revoked',
  AUTHORIZATION_DENIED: 'authorization.denied',
  ACCOUNT_STATUS_CHANGED: 'account.status.changed',
  ACCOUNT_SECURITY_CHANGED: 'account.security.changed',
  ACCOUNT_REGISTERED: 'account.registered',
  ACCOUNT_PROFILE_UPDATED: 'account.profile.updated',
  ACCOUNT_AVATAR_UPLOADED: 'account.avatar.uploaded',
  SELLER_APPLICATION_SUBMITTED: 'seller_application.submitted',
  PASSWORD_RESET_REQUESTED: 'password_reset.requested',
  PASSWORD_RESET_COMPLETED: 'password_reset.completed',
  BUSINESS_RESOURCE_CHANGED: 'business.resource.changed',
  ORDER_CREATED: 'order.created',
  ORDER_STATUS_CHANGED: 'order.status.changed',
  PAYMENT_STATUS_CHANGED: 'payment.status.changed',
  RATING_CREATED: 'rating.created',
  ADMIN_RESOURCE_CHANGED: 'admin.resource.changed',
  ADMIN_DATA_EXPORTED: 'admin.data.exported',
});

export const AUDIT_OUTCOMES = Object.freeze({
  SUCCESS: 'success',
  FAILURE: 'failure',
  DENIED: 'denied',
});

export const AUDIT_EVENT_CATALOG = Object.freeze({
  [AUDIT_EVENT_TYPES.SECURITY_AUTHENTICATION]: Object.freeze([
    AUDIT_ACTIONS.AUTHENTICATION_SUCCEEDED,
    AUDIT_ACTIONS.AUTHENTICATION_FAILED,
  ]),
  [AUDIT_EVENT_TYPES.SECURITY_AUTHORIZATION]: Object.freeze([
    AUDIT_ACTIONS.ROLE_ASSIGNED,
    AUDIT_ACTIONS.ROLE_REVOKED,
    AUDIT_ACTIONS.AUTHORIZATION_DENIED,
  ]),
  [AUDIT_EVENT_TYPES.SECURITY_ACCOUNT]: Object.freeze([
    AUDIT_ACTIONS.ACCOUNT_STATUS_CHANGED,
    AUDIT_ACTIONS.ACCOUNT_SECURITY_CHANGED,
    AUDIT_ACTIONS.ACCOUNT_REGISTERED,
    AUDIT_ACTIONS.ACCOUNT_PROFILE_UPDATED,
    AUDIT_ACTIONS.ACCOUNT_AVATAR_UPLOADED,
    AUDIT_ACTIONS.SELLER_APPLICATION_SUBMITTED,
    AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
    AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
  ]),
  [AUDIT_EVENT_TYPES.BUSINESS_STATE]: Object.freeze([
    AUDIT_ACTIONS.BUSINESS_RESOURCE_CHANGED,
    AUDIT_ACTIONS.ORDER_CREATED,
    AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
    AUDIT_ACTIONS.PAYMENT_STATUS_CHANGED,
    AUDIT_ACTIONS.RATING_CREATED,
  ]),
  [AUDIT_EVENT_TYPES.ADMIN_MUTATION]: Object.freeze([AUDIT_ACTIONS.ADMIN_RESOURCE_CHANGED]),
  [AUDIT_EVENT_TYPES.ADMIN_EXPORT]: Object.freeze([AUDIT_ACTIONS.ADMIN_DATA_EXPORTED]),
});

export const ALLOWED_EVENT_TYPES = Object.freeze(Object.values(AUDIT_EVENT_TYPES));
export const ALLOWED_ACTIONS = Object.freeze(Object.values(AUDIT_ACTIONS));
export const ALLOWED_OUTCOMES = Object.freeze(Object.values(AUDIT_OUTCOMES));

export function isValidEventType(eventType) {
  return typeof eventType === 'string' && ALLOWED_EVENT_TYPES.includes(eventType);
}

export function isValidAction(action) {
  return typeof action === 'string' && ALLOWED_ACTIONS.includes(action);
}

export function isValidOutcome(outcome) {
  return typeof outcome === 'string' && ALLOWED_OUTCOMES.includes(outcome);
}

export function isActionAllowedForEventType(eventType, action) {
  if (!isValidEventType(eventType) || !isValidAction(action)) {
    return false;
  }
  // eslint-disable-next-line security/detect-object-injection
  const actions = AUDIT_EVENT_CATALOG[eventType];
  return Array.isArray(actions) && actions.includes(action);
}
