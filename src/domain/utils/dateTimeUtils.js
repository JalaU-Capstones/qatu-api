import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  ISO_8601_WITH_OFFSET_REGEX,
} from '../constants/timeZones.js';

/**
 * Validates whether a given string is a recognized IANA time zone identifier.
 *
 * @param {unknown} timeZone
 * @returns {boolean}
 */
export function isValidIanaTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') {
    return false;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timeZone.trim() });
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates whether a given string is a valid BCP 47 locale / language tag.
 *
 * @param {unknown} locale
 * @returns {boolean}
 */
export function isValidLocale(locale) {
  if (typeof locale !== 'string' || locale.trim() === '') {
    return false;
  }
  const trimmed = locale.trim();
  // Basic BCP 47 pattern check (2-3 letter language tag, optional script and region)
  // eslint-disable-next-line security/detect-unsafe-regex
  if (!/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/i.test(trimmed)) {
    return false;
  }
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([trimmed]).length > 0;
  } catch {
    return false;
  }
}

/**
 * Resolves the presentation locale following ADR-030 precedence:
 * 1. Valid user profile locale
 * 2. Valid client / header locale (e.g. from Accept-Language or X-Locale)
 * 3. Fallback locale ('en')
 *
 * @param {Object} [options]
 * @param {string} [options.userLocale]
 * @param {string} [options.headerLocale]
 * @param {string} [options.fallbackLocale='en']
 * @returns {string}
 */
export function resolveLocale({ userLocale, headerLocale, fallbackLocale = DEFAULT_LOCALE } = {}) {
  if (isValidLocale(userLocale)) {
    return userLocale.trim();
  }

  if (typeof headerLocale === 'string' && headerLocale.trim() !== '') {
    // Parse possible comma-separated Accept-Language tags: "es-BO,es;q=0.9,en;q=0.8"
    const candidates = headerLocale.split(',').map((part) => part.split(';')[0].trim());
    for (const candidate of candidates) {
      if (isValidLocale(candidate)) {
        return candidate;
      }
    }
  }

  if (isValidLocale(fallbackLocale)) {
    return fallbackLocale.trim();
  }

  return DEFAULT_LOCALE;
}

/**
 * Resolves the presentation IANA time zone following ADR-030 precedence:
 * 1. Valid explicit user time-zone preference (when available)
 * 2. Valid client / browser resolved IANA time zone (e.g. from X-Timezone header)
 * 3. Fallback time zone ('UTC')
 *
 * @param {Object} [options]
 * @param {string} [options.userTimeZone]
 * @param {string} [options.headerTimeZone]
 * @param {string} [options.fallbackTimeZone='UTC']
 * @returns {string}
 */
export function resolveTimeZone({
  userTimeZone,
  headerTimeZone,
  fallbackTimeZone = DEFAULT_TIMEZONE,
} = {}) {
  if (isValidIanaTimeZone(userTimeZone)) {
    return userTimeZone.trim();
  }

  if (isValidIanaTimeZone(headerTimeZone)) {
    return headerTimeZone.trim();
  }

  if (isValidIanaTimeZone(fallbackTimeZone)) {
    return fallbackTimeZone.trim();
  }

  return DEFAULT_TIMEZONE;
}

/**
 * Parses and normalizes an input datetime representing an instant to a UTC Date.
 * Rejects timezone-naive datetime strings per SP-29 / ADR-030 requirements.
 *
 * @param {string|Date|number} input
 * @returns {Date}
 * @throws {Error} If input is invalid or missing timezone offset / Z.
 */
export function parseUtcInstant(input) {
  if (input === null || input === undefined) {
    throw new Error('Datetime instant is required');
  }

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new Error('Invalid date instance');
    }
    return new Date(input.getTime());
  }

  if (typeof input === 'number') {
    if (Number.isNaN(input) || !Number.isFinite(input)) {
      throw new Error('Invalid numeric timestamp');
    }
    return new Date(input);
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!ISO_8601_WITH_OFFSET_REGEX.test(trimmed)) {
      throw new Error(
        'Timestamp must be an ISO-8601 string with Z or an explicit UTC offset (e.g. 2026-11-29T18:35:12Z or 2026-11-29T13:35:12-05:00)'
      );
    }

    const timestamp = Date.parse(trimmed);
    if (Number.isNaN(timestamp)) {
      throw new Error('Invalid ISO-8601 timestamp');
    }

    return new Date(timestamp);
  }

  throw new Error('Unsupported datetime input type');
}

/**
 * Formats a given instant into canonical ISO-8601 UTC string with 'Z' suffix.
 *
 * @param {Date|string|number} date
 * @returns {string}
 */
export function formatUtcIso(date) {
  const instant = parseUtcInstant(date);
  return instant.toISOString();
}

/**
 * Formats an instant as an ISO-8601 timestamp with the offset active in an IANA
 * time zone at that instant. The UTC instant and its millisecond precision are
 * preserved; only its textual offset representation changes.
 *
 * @param {Date|string|number} instant
 * @param {Object} [options]
 * @param {string} [options.timeZone='UTC']
 * @returns {string}
 */
export function formatIsoWithTimeZone(instant, { timeZone } = {}) {
  const date = parseUtcInstant(instant);
  const resolvedTimeZone = resolveTimeZone({ userTimeZone: timeZone });
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: resolvedTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const rawOffset = fields.timeZoneName === 'GMT' ? 'Z' : fields.timeZoneName.replace('GMT', '');
  const offset = rawOffset === '+00:00' || rawOffset === '-00:00' ? 'Z' : rawOffset;

  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}:${fields.second}.${fields.fractionalSecond}${offset}`;
}

/**
 * Formats a UTC instant into a localized string for human presentation.
 * Safely handles fallback if locale or timeZone is invalid.
 * Uses IANA rules to properly handle daylight-saving transitions.
 *
 * @param {Date|string|number} instant
 * @param {Object} [options]
 * @param {string} [options.locale='en']
 * @param {string} [options.timeZone='UTC']
 * @param {Intl.DateTimeFormatOptions} [options.formatOptions]
 * @returns {string}
 */
export function formatLocalizedDateTime(instant, { locale, timeZone, formatOptions = {} } = {}) {
  const date = parseUtcInstant(instant);
  const resolvedLocale = resolveLocale({ userLocale: locale });
  const resolvedTimeZone = resolveTimeZone({ userTimeZone: timeZone });

  return new Intl.DateTimeFormat(resolvedLocale, {
    timeZone: resolvedTimeZone,
    ...formatOptions,
  }).format(date);
}
