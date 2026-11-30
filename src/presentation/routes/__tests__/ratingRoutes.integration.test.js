import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { supabase } from '../../../infrastructure/config/supabase.js';
import { createRatingRouter } from '../ratingRoutes.js';

vi.mock('../../../infrastructure/config/supabase.js', () => ({
  supabase: { auth: { getUser: vi.fn() } },
}));

const BUYER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const PRODUCT_ID = '7e2b9a6c-1f2d-4b6e-8c3a-9d5f1e2a4b7c';
const SELLER_ID = 'b1f0cd00-0d1c-4ef9-cc7e-7cc0ce491b22';
const ORDER_ID = '9d1e2f3a-4b5c-6d7e-8f9a-0b1c2d3e4f5a';
const TOKEN = 'integration-valid-token';

describe('Rating HTTP integration', () => {
  let app;
  let createRatingUseCase;
  let getProductRatingsUseCase;
  let getSellerRatingsUseCase;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: BUYER_ID, email: 'buyer@example.com', user_metadata: {} } },
      error: null,
    });
    createRatingUseCase = { execute: vi.fn() };
    getProductRatingsUseCase = {
      execute: vi.fn().mockResolvedValue({
        data: [{ product_id: PRODUCT_ID, rating: 5, created_at: '2026-11-29T18:35:12.365Z' }],
        meta: { timestamp: '2026-11-29T18:35:12.365Z' },
      }),
    };
    getSellerRatingsUseCase = {
      execute: vi.fn().mockResolvedValue({
        data: [{ seller_id: SELLER_ID, rating: 4, created_at: '2026-11-29T18:35:12.365Z' }],
        meta: { timestamp: '2026-11-29T18:35:12.365Z' },
      }),
    };
    app = createApp({
      ratingRoutes: createRatingRouter({
        createRatingUseCase,
        getProductRatingsUseCase,
        getSellerRatingsUseCase,
      }),
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns 403 for no delivered purchase and 409 for duplicates', async () => {
    const forbidden = new Error('Rating requires a delivered purchase');
    forbidden.statusCode = 403;
    const conflict = new Error('You have already rated this target');
    conflict.statusCode = 409;
    createRatingUseCase.execute.mockRejectedValueOnce(forbidden).mockRejectedValueOnce(conflict);

    const first = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: ORDER_ID, product_id: PRODUCT_ID, rating: 5 });
    const second = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: ORDER_ID, seller_id: SELLER_ID, rating: 4 });

    expect(first.status).toBe(403);
    expect(second.status).toBe(409);
  });

  it('lists product and seller ratings with timezone-formatted timestamps', async () => {
    const product = await request(app)
      .get(`/v1/products/${PRODUCT_ID}/ratings`)
      .set('X-Timezone', 'America/Bogota');
    const seller = await request(app)
      .get(`/v1/sellers/${SELLER_ID}/ratings`)
      .set('X-Timezone', 'America/Bogota');

    expect(product.status).toBe(200);
    expect(product.body.data[0].created_at).toBe('2026-11-29T13:35:12.365-05:00');
    expect(seller.status).toBe(200);
    expect(seller.body.data[0].created_at).toBe('2026-11-29T13:35:12.365-05:00');
  });
});
