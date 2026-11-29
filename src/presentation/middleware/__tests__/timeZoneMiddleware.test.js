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
});
