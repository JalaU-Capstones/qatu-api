import Joi from 'joi';
import { ALLOWED_ACTIONS, ALLOWED_EVENT_TYPES } from '../../domain/constants/auditLogEvents.js';

// eslint-disable-next-line security/detect-unsafe-regex
const RFC3339_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

const rfc3339DateTime = Joi.string()
  .pattern(RFC3339_REGEX)
  .custom((value, helpers) => {
    const timestamp = Date.parse(value);
    if (Number.isNaN(timestamp)) {
      return helpers.error('string.isoDate');
    }
    return value;
  })
  .messages({
    'string.pattern.base':
      '{{#label}} must be an RFC 3339 date-time with Z or an explicit UTC offset',
    'string.isoDate': '{{#label}} must be an RFC 3339 date-time with Z or an explicit UTC offset',
  });

export const adminAuditLogQuerySchema = Joi.object({
  actor_id: Joi.string().uuid().messages({
    'string.guid': 'actor_id must be a valid UUID',
  }),
  event_type: Joi.string()
    .valid(...ALLOWED_EVENT_TYPES)
    .messages({
      'any.only': `event_type must be one of: ${ALLOWED_EVENT_TYPES.join(', ')}`,
    }),
  action: Joi.string()
    .valid(...ALLOWED_ACTIONS)
    .messages({
      'any.only': `action must be one of: ${ALLOWED_ACTIONS.join(', ')}`,
    }),
  entity_type: Joi.string().min(1).max(64).messages({
    'string.min': 'entity_type must not be empty',
    'string.max': 'entity_type must not exceed 64 characters',
  }),
  entity_id: Joi.string().uuid().messages({
    'string.guid': 'entity_id must be a valid UUID',
  }),
  from: rfc3339DateTime,
  to: rfc3339DateTime,
  page: Joi.number().integer().min(1).default(1).messages({
    'number.min': 'page must be greater than or equal to 1',
  }),
  per_page: Joi.number().integer().min(1).max(100).default(20).messages({
    'number.min': 'per_page must be between 1 and 100',
    'number.max': 'per_page must be between 1 and 100',
  }),
})
  .custom((value, helpers) => {
    if (value.from && value.to) {
      const fromTime = new Date(value.from).getTime();
      const toTime = new Date(value.to).getTime();
      if (fromTime >= toTime) {
        return helpers.error('from.before', {}, { path: ['from'] });
      }
    }
    return value;
  })
  .messages({
    'from.before': 'from must be earlier than to',
  });
