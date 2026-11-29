/**
 * Platform-wide Time Zone and Locale Constants (SP-29 / ADR-030).
 */

export const DEFAULT_LOCALE = 'en';
export const DEFAULT_TIMEZONE = 'UTC';

export const COMMON_SUPPORTED_LOCALES = Object.freeze([
  'en',
  'es',
  'es-BO',
  'es-PE',
  'es-CO',
  'es-AR',
  'es-MX',
  'pt',
  'pt-BR',
]);

/* eslint-disable security/detect-unsafe-regex */
export const ISO_8601_UTC_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export const ISO_8601_WITH_OFFSET_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
/* eslint-enable security/detect-unsafe-regex */
