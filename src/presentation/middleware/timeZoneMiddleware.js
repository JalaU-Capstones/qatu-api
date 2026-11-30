import {
  formatIsoWithTimeZone,
  isValidIanaTimeZone,
  isValidLocale,
  resolveLocale,
  resolveTimeZone,
} from '../../domain/utils/dateTimeUtils.js';
import { ISO_8601_WITH_OFFSET_REGEX } from '../../domain/constants/timeZones.js';

const TIMESTAMP_FIELD_PATTERN = /(?:_at|At|timestamp)$/i;

function serializeTimestampFields(value, timeZone, fieldName = '', seen = new WeakSet()) {
  if (value instanceof Date) {
    return TIMESTAMP_FIELD_PATTERN.test(fieldName)
      ? formatIsoWithTimeZone(value, { timeZone })
      : value.toJSON();
  }
  if (typeof value === 'string' && TIMESTAMP_FIELD_PATTERN.test(fieldName)) {
    if (ISO_8601_WITH_OFFSET_REGEX.test(value) && !Number.isNaN(Date.parse(value))) {
      return formatIsoWithTimeZone(value, { timeZone });
    }
    return value;
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) {
    throw new TypeError('Converting circular structure to JSON');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => serializeTimestampFields(item, timeZone, fieldName, seen));
    }
    if (typeof value.toJSON === 'function') {
      return serializeTimestampFields(value.toJSON(), timeZone, fieldName, seen);
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        serializeTimestampFields(child, timeZone, key, seen),
      ])
    );
  } finally {
    seen.delete(value);
  }
}

function installTimeZoneJsonSerializer(req, res) {
  if (typeof res.json !== 'function') return;
  const json = res.json;
  res.json = function jsonWithResolvedTimeZone(body) {
    return json.call(this, serializeTimestampFields(body, req.timeZone));
  };
}

/**
 * Middleware that extracts and resolves presentation locale and IANA time zone
 * for the incoming request according to SP-29 and ADR-030 fallback rules.
 *
 * Resolution order:
 *   Locale:   user profile locale → X-Locale header → Accept-Language header → 'en'
 *   TimeZone: user profile timezone → X-Timezone header → query ?timezone → 'UTC'
 *
 * Attaches to request:
 * - `req.locale`:   Validated BCP 47 locale tag (defaults to 'en')
 * - `req.timeZone`: Validated IANA time zone identifier (defaults to 'UTC')
 *
 * Sets response headers for client observability (ADR-030):
 * - `X-Resolved-Locale`:   The effective locale used for this request
 * - `X-Resolved-Timezone`: The effective IANA timezone used for this request
 */
export function timeZoneMiddleware(req, res, next) {
  const requestedLocale = req.headers['x-locale'];
  const headerLocale = isValidLocale(requestedLocale)
    ? requestedLocale
    : req.headers['accept-language'];
  const userLocale = req.user?.locale;
  req.locale = resolveLocale({ userLocale, headerLocale });

  const requestedTimeZone = req.headers['x-timezone'];
  const headerTimeZone = isValidIanaTimeZone(requestedTimeZone)
    ? requestedTimeZone
    : req.query?.timezone;
  const userTimeZone = req.user?.time_zone || req.user?.timezone;
  req.timeZone = resolveTimeZone({ userTimeZone, headerTimeZone });

  // Echo the resolved values so clients can confirm what the server applied (if res.setHeader exists)
  if (res && typeof res.setHeader === 'function') {
    res.setHeader('X-Resolved-Locale', req.locale);
    res.setHeader('X-Resolved-Timezone', req.timeZone);
  }

  installTimeZoneJsonSerializer(req, res);

  return next();
}
