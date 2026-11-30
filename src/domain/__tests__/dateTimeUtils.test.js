import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, DEFAULT_TIMEZONE } from '../constants/timeZones.js';
import {
  formatLocalizedDateTime,
  formatIsoWithTimeZone,
  formatUtcIso,
  isValidIanaTimeZone,
  isValidLocale,
  parseUtcInstant,
  resolveLocale,
  resolveTimeZone,
} from '../utils/dateTimeUtils.js';

describe('dateTimeUtils (SP-29 / ADR-030)', () => {
  describe('isValidIanaTimeZone', () => {
    it('returns true for recognized IANA time zones', () => {
      expect(isValidIanaTimeZone('UTC')).toBe(true);
      expect(isValidIanaTimeZone('America/La_Paz')).toBe(true);
      expect(isValidIanaTimeZone('America/New_York')).toBe(true);
      expect(isValidIanaTimeZone('Europe/London')).toBe(true);
      expect(isValidIanaTimeZone('Asia/Tokyo')).toBe(true);
    });

    it('returns false for unrecognized or invalid time zones', () => {
      expect(isValidIanaTimeZone('Invalid/Zone')).toBe(false);
      expect(isValidIanaTimeZone('GMT+5')).toBe(false);
      expect(isValidIanaTimeZone('')).toBe(false);
      expect(isValidIanaTimeZone(null)).toBe(false);
      expect(isValidIanaTimeZone(undefined)).toBe(false);
      expect(isValidIanaTimeZone(123)).toBe(false);
    });
  });

  describe('isValidLocale', () => {
    it('returns true for standard BCP 47 language and locale tags', () => {
      expect(isValidLocale('en')).toBe(true);
      expect(isValidLocale('es')).toBe(true);
      expect(isValidLocale('es-BO')).toBe(true);
      expect(isValidLocale('es-419')).toBe(true);
      expect(isValidLocale('pt-BR')).toBe(true);
      expect(isValidLocale('en-US')).toBe(true);
    });

    it('returns false for invalid locale strings', () => {
      expect(isValidLocale('not-a-locale-12345')).toBe(false);
      expect(isValidLocale('')).toBe(false);
      expect(isValidLocale(null)).toBe(false);
      expect(isValidLocale(undefined)).toBe(false);
      expect(isValidLocale('123')).toBe(false);
    });
  });

  describe('resolveLocale', () => {
    it('prefers userLocale when valid', () => {
      const locale = resolveLocale({
        userLocale: 'es-BO',
        headerLocale: 'en-US',
      });
      expect(locale).toBe('es-BO');
    });

    it('falls back to headerLocale when userLocale is absent or invalid', () => {
      const locale = resolveLocale({
        userLocale: 'invalid_locale',
        headerLocale: 'es-PE,es;q=0.9,en;q=0.8',
      });
      expect(locale).toBe('es-PE');
    });

    it('falls back to default "en" when both userLocale and headerLocale are invalid or absent', () => {
      expect(resolveLocale({})).toBe(DEFAULT_LOCALE);
      expect(
        resolveLocale({
          userLocale: 'bad',
          headerLocale: 'bad',
        })
      ).toBe('en');
    });
  });

  describe('resolveTimeZone', () => {
    it('prefers userTimeZone when valid', () => {
      const zone = resolveTimeZone({
        userTimeZone: 'America/La_Paz',
        headerTimeZone: 'America/New_York',
      });
      expect(zone).toBe('America/La_Paz');
    });

    it('falls back to headerTimeZone when userTimeZone is absent or invalid', () => {
      const zone = resolveTimeZone({
        userTimeZone: 'Invalid/Zone',
        headerTimeZone: 'America/New_York',
      });
      expect(zone).toBe('America/New_York');
    });

    it('falls back to default "UTC" when both are absent or invalid', () => {
      expect(resolveTimeZone({})).toBe(DEFAULT_TIMEZONE);
      expect(
        resolveTimeZone({
          userTimeZone: 'Fake/Zone',
          headerTimeZone: 'Another/Fake',
        })
      ).toBe('UTC');
    });
  });

  describe('parseUtcInstant', () => {
    it('accepts Date instances and numeric timestamps', () => {
      const now = new Date();
      expect(parseUtcInstant(now)).toEqual(now);
      expect(parseUtcInstant(now.getTime())).toEqual(now);
    });

    it('accepts ISO-8601 strings ending in Z', () => {
      const parsed = parseUtcInstant('2026-11-29T18:35:12.000Z');
      expect(parsed.toISOString()).toBe('2026-11-29T18:35:12.000Z');
    });

    it('accepts ISO-8601 strings with explicit UTC offsets and normalizes to UTC', () => {
      // 14:35:12 -04:00 is 18:35:12 UTC
      const parsed = parseUtcInstant('2026-11-29T14:35:12-04:00');
      expect(parsed.toISOString()).toBe('2026-11-29T18:35:12.000Z');
    });

    it('rejects timezone-naive datetime strings without offset or Z', () => {
      expect(() => parseUtcInstant('2026-11-29T18:35:12')).toThrow(
        /Timestamp must be an ISO-8601 string with Z or an explicit UTC offset/
      );
      expect(() => parseUtcInstant('2026-11-29')).toThrow(
        /Timestamp must be an ISO-8601 string with Z or an explicit UTC offset/
      );
    });

    it('rejects malformed strings and unsupported types', () => {
      expect(() => parseUtcInstant('not-a-date')).toThrow();
      expect(() => parseUtcInstant(null)).toThrow('Datetime instant is required');
      expect(() => parseUtcInstant({})).toThrow('Unsupported datetime input type');
    });
  });

  describe('formatUtcIso', () => {
    it('serializes canonical UTC ISO-8601 strings ending in Z', () => {
      const date = new Date('2026-11-29T18:35:12.000Z');
      expect(formatUtcIso(date)).toBe('2026-11-29T18:35:12.000Z');
      expect(formatUtcIso('2026-11-29T14:35:12-04:00')).toBe('2026-11-29T18:35:12.000Z');
    });
  });

  describe('formatIsoWithTimeZone', () => {
    const instant = '2026-11-29T18:35:12.365Z';

    it.each([
      ['America/Bogota', '2026-11-29T13:35:12.365-05:00'],
      ['America/Argentina/Buenos_Aires', '2026-11-29T15:35:12.365-03:00'],
      ['America/Mexico_City', '2026-11-29T12:35:12.365-06:00'],
      ['Asia/Kolkata', '2026-11-30T00:05:12.365+05:30'],
      ['UTC', '2026-11-29T18:35:12.365Z'],
    ])('formats %s with its active offset and preserves milliseconds', (timeZone, expected) => {
      expect(formatIsoWithTimeZone(instant, { timeZone })).toBe(expected);
    });

    it('applies the offset in effect at each daylight-saving transition', () => {
      expect(
        formatIsoWithTimeZone('2026-01-15T18:00:00.007Z', {
          timeZone: 'America/Santiago',
        })
      ).toBe('2026-01-15T15:00:00.007-03:00');
      expect(
        formatIsoWithTimeZone('2026-07-15T18:00:00.007Z', {
          timeZone: 'America/Santiago',
        })
      ).toBe('2026-07-15T14:00:00.007-04:00');
    });

    it('falls back to UTC for an invalid time zone', () => {
      expect(formatIsoWithTimeZone(instant, { timeZone: 'Invalid/Zone' })).toBe(instant);
    });
  });

  describe('formatLocalizedDateTime', () => {
    const instant = '2026-11-29T18:35:12.000Z';

    it('formats localized representation in America/La_Paz (UTC-4)', () => {
      const formatted = formatLocalizedDateTime(instant, {
        locale: 'es-BO',
        timeZone: 'America/La_Paz',
        formatOptions: {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        },
      });

      // 18:35 UTC - 4 hours = 14:35
      expect(formatted).toBe('14:35');
    });

    it('correctly handles daylight-saving time in America/New_York (EST vs EDT)', () => {
      // Winter (EST, UTC-5): Jan 15 18:00 UTC -> 13:00 EST
      const winterInstant = '2026-01-15T18:00:00Z';
      const winterFormatted = formatLocalizedDateTime(winterInstant, {
        locale: 'en-US',
        timeZone: 'America/New_York',
        formatOptions: { hour: 'numeric', hourCycle: 'h23' },
      });
      expect(winterFormatted).toBe('13');

      // Summer (EDT, UTC-4): Jul 15 18:00 UTC -> 14:00 EDT
      const summerInstant = '2026-07-15T18:00:00Z';
      const summerFormatted = formatLocalizedDateTime(summerInstant, {
        locale: 'en-US',
        timeZone: 'America/New_York',
        formatOptions: { hour: 'numeric', hourCycle: 'h23' },
      });
      expect(summerFormatted).toBe('14');
    });

    it('safely falls back to default locale and UTC when given invalid presentation settings', () => {
      const formatted = formatLocalizedDateTime(instant, {
        locale: 'totally-invalid-locale',
        timeZone: 'totally-invalid-timezone',
        formatOptions: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
      });

      // Falls back to en + UTC (18:35)
      expect(formatted).toBe('18:35');
    });
  });
});
