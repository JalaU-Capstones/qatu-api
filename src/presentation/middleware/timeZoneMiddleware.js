import { resolveLocale, resolveTimeZone } from '../../domain/utils/dateTimeUtils.js';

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
  const headerLocale = req.headers['x-locale'] || req.headers['accept-language'];
  const userLocale = req.user?.locale;
  req.locale = resolveLocale({ userLocale, headerLocale });

  const headerTimeZone = req.headers['x-timezone'] || req.query?.timezone;
  const userTimeZone = req.user?.time_zone || req.user?.timezone;
  req.timeZone = resolveTimeZone({ userTimeZone, headerTimeZone });

  // Echo the resolved values so clients can confirm what the server applied (if res.setHeader exists)
  if (res && typeof res.setHeader === 'function') {
    res.setHeader('X-Resolved-Locale', req.locale);
    res.setHeader('X-Resolved-Timezone', req.timeZone);
  }

  return next();
}
