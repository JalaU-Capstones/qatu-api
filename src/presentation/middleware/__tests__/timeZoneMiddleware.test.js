import { describe, expect, it, vi } from 'vitest';
import { timeZoneMiddleware } from '../timeZoneMiddleware.js';

describe('timeZoneMiddleware', () => {
  it('resolves default locale and timezone when no headers or user preferences exist', () => {
    const req = { headers: {} };
    const next = vi.fn();

    timeZoneMiddleware(req, {}, next);

    expect(req.locale).toBe('en');
    expect(req.timeZone).toBe('UTC');
    expect(next).toHaveBeenCalledOnce();
  });

  it('resolves locale and time zone from headers', () => {
    const req = {
      headers: {
        'x-locale': 'es-BO',
        'x-timezone': 'America/La_Paz',
      },
    };
    const next = vi.fn();

    timeZoneMiddleware(req, {}, next);

    expect(req.locale).toBe('es-BO');
    expect(req.timeZone).toBe('America/La_Paz');
    expect(next).toHaveBeenCalledOnce();
  });

  it('prefers user profile locale over Accept-Language header', () => {
    const req = {
      headers: {
        'accept-language': 'en-US,en;q=0.9',
      },
      user: {
        locale: 'es',
      },
    };
    const next = vi.fn();

    timeZoneMiddleware(req, {}, next);

    expect(req.locale).toBe('es');
    expect(req.timeZone).toBe('UTC');
    expect(next).toHaveBeenCalledOnce();
  });

  it('safely falls back when headers contain invalid values', () => {
    const req = {
      headers: {
        'x-locale': 'not_valid_locale_tag',
        'x-timezone': 'Invalid/Zone',
      },
    };
    const next = vi.fn();

    timeZoneMiddleware(req, {}, next);

    expect(req.locale).toBe('en');
    expect(req.timeZone).toBe('UTC');
    expect(next).toHaveBeenCalledOnce();
  });

  it('falls through invalid headers to valid fallback headers and query timezone', () => {
    const req = {
      headers: {
        'x-locale': 'invalid--locale',
        'accept-language': 'es-CO,es;q=0.9,en;q=0.8',
        'x-timezone': 'Invalid/Zone',
      },
      query: { timezone: 'America/Bogota' },
    };
    const res = { setHeader: vi.fn() };
    const next = vi.fn();

    timeZoneMiddleware(req, res, next);

    expect(req.locale).toBe('es-CO');
    expect(req.timeZone).toBe('America/Bogota');
    expect(res.setHeader).toHaveBeenCalledWith('X-Resolved-Locale', 'es-CO');
    expect(res.setHeader).toHaveBeenCalledWith('X-Resolved-Timezone', 'America/Bogota');
    expect(next).toHaveBeenCalledOnce();
  });
});
