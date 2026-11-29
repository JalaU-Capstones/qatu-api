import { resolveLocale, resolveTimeZone } from '../../domain/utils/dateTimeUtils.js';

/**
 * Middleware that extracts and resolves presentation locale and IANA time zone
 * for the incoming request according to SP-29 and ADR-030 fallback rules.
 *
 * Attaches:
 * - `req.locale`: Validated BCP 47 locale (defaults to 'en')
 * - `req.timeZone`: Validated IANA time zone (defaults to 'UTC')
 */
export function timeZoneMiddleware(req, _res, next) {
  const headerLocale = req.headers['x-locale'] || req.headers['accept-language'];
  const userLocale = req.user?.locale;
  req.locale = resolveLocale({ userLocale, headerLocale });

  const headerTimeZone = req.headers['x-timezone'] || req.query?.timezone;
  const userTimeZone = req.user?.time_zone || req.user?.timezone;
  req.timeZone = resolveTimeZone({ userTimeZone, headerTimeZone });

  return next();
}
