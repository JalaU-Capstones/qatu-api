import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { ISO_8601_UTC_REGEX } from '../../../domain/constants/timeZones.js';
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

  it('serves endpoints with canonical UTC ISO-8601 timestamps ending in Z', async () => {
    const res = await request(app)
      .get('/v1/categories')
      .set('X-Timezone', 'America/La_Paz')
      .set('Accept-Language', 'es-BO,es;q=0.9');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('meta');
    expect(res.body.meta).toHaveProperty('timestamp');

    // Canonical UTC ISO-8601 timestamp must end in 'Z'
    expect(res.body.meta.timestamp).toMatch(ISO_8601_UTC_REGEX);
  });

  it('safely handles invalid locale and time-zone headers without errors or mutations', async () => {
    const res = await request(app)
      .get('/v1/categories')
      .set('X-Timezone', 'Completely/Bogus_Zone')
      .set('Accept-Language', 'invalid--locale@@@');

    expect(res.status).toBe(200);
    expect(res.body.meta.timestamp).toMatch(ISO_8601_UTC_REGEX);
  });
});
