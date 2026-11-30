import { Router } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { createCategoryRouter } from '../categoryRoutes.js';

describe('Platform-wide Time Zone & Locale Integration (SP-29 / ADR-030)', () => {
  let app;
  let mockListCategoriesUseCase;

  const sampleCategory = {
    id: 'b2d3c4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
    name: 'Electronics',
    slug: 'electronics',
    description: 'Gadgets and electronic devices.',
    parent_id: null,
    position: 1,
    is_active: true,
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-01T00:00:00.000Z',
  };

  beforeEach(() => {
    mockListCategoriesUseCase = {
      execute: vi.fn().mockImplementation(async () => ({
        data: [sampleCategory],
        meta: {
          page: 1,
          per_page: 20,
          total: 1,
          total_pages: 1,
          timestamp: new Date().toISOString(),
        },
      })),
    };

    app = createApp({
      categoryRoutes: createCategoryRouter({
        listCategoriesUseCase: mockListCategoriesUseCase,
      }),
    });
  });

  it('serializes resource and envelope timestamps in the requested time zone', async () => {
    const res = await request(app)
      .get('/v1/categories')
      .set('X-Timezone', 'America/Bogota')
      .set('Accept-Language', 'es-BO,es;q=0.9');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('meta');
    expect(res.body.meta).toHaveProperty('timestamp');
    expect(res.body.meta.timestamp).toMatch(/-05:00$/);
    expect(res.body.data[0].created_at).toBe('2026-09-30T19:00:00.000-05:00');
    expect(res.body.data[0].updated_at).toBe('2026-09-30T19:00:00.000-05:00');
    expect(res.headers['x-resolved-timezone']).toBe('America/Bogota');
    expect(res.headers['x-resolved-locale']).toBe('es-BO');
  });

  it('safely handles invalid locale and time-zone headers with fallbacks', async () => {
    const res = await request(app)
      .get('/v1/categories')
      .set('X-Timezone', 'Completely/Bogus_Zone')
      .set('Accept-Language', 'invalid--locale@@@');

    expect(res.status).toBe(200);
    expect(res.body.meta.timestamp).toMatch(/Z$/);
    expect(res.headers['x-resolved-timezone']).toBe('UTC');
    expect(res.headers['x-resolved-locale']).toBe('en');
  });

  it('correctly resolves multiple Latin American locales and time zones via headers', async () => {
    const latamCases = [
      { locale: 'es-CO', timeZone: 'America/Bogota' },
      { locale: 'es-MX', timeZone: 'America/Mexico_City' },
      { locale: 'es-AR', timeZone: 'America/Argentina/Buenos_Aires' },
      { locale: 'pt-BR', timeZone: 'America/Sao_Paulo' },
      { locale: 'es-CL', timeZone: 'America/Santiago' },
      { locale: 'es-PE', timeZone: 'America/Lima' },
    ];

    for (const testCase of latamCases) {
      const res = await request(app)
        .get('/v1/categories')
        .set('X-Locale', testCase.locale)
        .set('X-Timezone', testCase.timeZone);

      expect(res.status).toBe(200);
      expect(res.headers['x-resolved-locale']).toBe(testCase.locale);
      expect(res.headers['x-resolved-timezone']).toBe(testCase.timeZone);
      expect(res.body.meta.timestamp).toMatch(
        testCase.timeZone === 'America/Bogota'
          ? /-05:00$/
          : testCase.timeZone === 'America/Mexico_City'
            ? /-06:00$/
            : testCase.timeZone === 'America/Lima'
              ? /-05:00$/
              : testCase.timeZone === 'America/La_Paz'
                ? /-04:00$/
                : /(?:-03:00|-04:00)$/
      );
    }
  });

  it('transforms nested timestamp fields without changing unrelated ISO-looking strings', async () => {
    mockListCategoriesUseCase.execute.mockResolvedValue({
      data: [
        {
          ...sampleCategory,
          nested: { published_at: '2026-11-29T18:35:12.365Z' },
          description: 'Imported at 2026-11-29T18:35:12.365Z',
        },
      ],
      meta: { timestamp: '2026-11-29T18:35:12.365Z' },
    });

    const res = await request(app)
      .get('/v1/categories')
      .set('X-Timezone', 'America/Argentina/Buenos_Aires');

    expect(res.status).toBe(200);
    expect(res.body.data[0].nested.published_at).toBe('2026-11-29T15:35:12.365-03:00');
    expect(res.body.data[0].description).toBe('Imported at 2026-11-29T18:35:12.365Z');
    expect(res.body.meta.timestamp).toBe('2026-11-29T15:35:12.365-03:00');
  });

  it('applies two requested offsets across platform module response envelopes', async () => {
    const timestamp = '2026-11-29T18:35:12.365Z';
    const router = (route = '/') => {
      const instance = Router();
      instance.get(route, (_req, res) =>
        res.json({
          data: [{ created_at: timestamp, updated_at: timestamp }],
          meta: { timestamp },
        })
      );
      return instance;
    };
    const profileRoutes = Router().get('/:id', (_req, res) =>
      res.json({ data: { created_at: timestamp, updated_at: timestamp }, meta: { timestamp } })
    );
    const adminReportRoutes = Router().get('/sales', (_req, res) =>
      res.json({ data: [], meta: { timestamp } })
    );
    const moduleApp = createApp({
      profileRoutes,
      productRoutes: router(),
      categoryRoutes: router(),
      cartRoutes: router(),
      orderRoutes: router(),
      sellerApplicationRoutes: router(),
      adminAuditLogRoutes: router(),
      adminReportRoutes,
      recordAuditEventUseCase: { execute: vi.fn().mockResolvedValue(null) },
    });
    const endpoints = [
      '/v1/profiles/profile-id',
      '/v1/products',
      '/v1/categories',
      '/v1/cart',
      '/v1/orders',
      '/v1/seller-applications',
      '/v1/admin/audit-logs',
      '/v1/admin/reports/sales',
    ];

    for (const [timeZone, offset, localDay] of [
      ['America/Bogota', '-05:00', '2026-11-29T13:35:12.365'],
      ['America/Argentina/Buenos_Aires', '-03:00', '2026-11-29T15:35:12.365'],
    ]) {
      for (const endpoint of endpoints) {
        const res = await request(moduleApp).get(endpoint).set('X-Timezone', timeZone);
        expect(res.status, endpoint).toBe(200);
        expect(res.headers['x-resolved-timezone']).toBe(timeZone);
        expect(res.body.meta.timestamp).toBe(`${localDay}${offset}`);
        const resource = Array.isArray(res.body.data) ? res.body.data[0] : res.body.data;
        if (resource?.created_at) {
          expect(resource.created_at).toBe(`${localDay}${offset}`);
          expect(resource.updated_at).toBe(`${localDay}${offset}`);
        }
      }
    }
  });
});
