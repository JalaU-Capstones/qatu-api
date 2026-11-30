import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { supabase } from '../../../infrastructure/config/supabase.js';
import { createRatingRouter } from '../ratingRoutes.js';

vi.mock('../../../infrastructure/config/supabase.js', () => ({
  supabase: { auth: { getUser: vi.fn() } },
}));

const USER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const PRODUCT_ID = '7e2b9a6c-1f2d-4b6e-8c3a-9d5f1e2a4b7c';
const SELLER_ID = 'b1f0cd00-0d1c-4ef9-cc7e-7cc0ce491b22';
const ORDER_ID = '9d1e2f3a-4b5c-6d7e-8f9a-0b1c2d3e4f5a';
const VALID_TOKEN = 'valid-supabase-token';

const withAuth = (testRequest) => testRequest.set('Authorization', `Bearer ${VALID_TOKEN}`);

describe('Rating routes', () => {
  let app;
  let createRatingUseCase;
  let getProductRatingsUseCase;
  let getSellerRatingsUseCase;
  let profileRepository;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabase.auth.getUser.mockImplementation(async (token) => {
      // eslint-disable-next-line security/detect-possible-timing-attacks
      if (token === VALID_TOKEN) {
        return {
          data: { user: { id: USER_ID, email: 'buyer@example.com', user_metadata: {} } },
          error: null,
        };
      }
      return { data: { user: null }, error: { message: 'invalid token' } };
    });
    createRatingUseCase = { execute: vi.fn() };
    getProductRatingsUseCase = { execute: vi.fn() };
    getSellerRatingsUseCase = { execute: vi.fn() };
    profileRepository = { getRoleNames: vi.fn().mockResolvedValue(['buyer']) };
    app = createApp({
      ratingRoutes: createRatingRouter({
        createRatingUseCase,
        getProductRatingsUseCase,
        getSellerRatingsUseCase,
        profileRepository,
      }),
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('requires authentication for POST /v1/ratings', async () => {
    const response = await request(app).post('/v1/ratings').send({
      order_id: ORDER_ID,
      product_id: PRODUCT_ID,
      rating: 5,
    });
    expect(response.status).toBe(401);
  });

  it('creates a product rating and formats timestamps for the timezone', async () => {
    createRatingUseCase.execute.mockResolvedValue({
      data: {
        id: 'c3e1ef33-3f4a-4c20-ff11-1ff3f1724e55',
        buyer_id: USER_ID,
        order_id: ORDER_ID,
        product_id: PRODUCT_ID,
        seller_id: null,
        rating: 5,
        created_at: '2026-11-29T18:35:12.365Z',
        updated_at: '2026-11-29T18:35:12.365Z',
      },
      meta: { timestamp: '2026-11-29T18:35:12.365Z' },
    });
    const response = await withAuth(
      request(app)
        .post('/v1/ratings')
        .set('X-Timezone', 'America/Bogota')
        .send({ order_id: ORDER_ID, product_id: PRODUCT_ID, rating: 5, comment: 'Great' })
    );
    expect(response.status).toBe(201);
    expect(response.headers['x-resolved-timezone']).toBe('America/Bogota');
    expect(response.body.data.created_at).toBe('2026-11-29T13:35:12.365-05:00');
  });

  it('returns 403 from eligibility failures', async () => {
    const error = new Error('Rating requires a delivered purchase');
    error.statusCode = 403;
    createRatingUseCase.execute.mockRejectedValue(error);
    const response = await withAuth(
      request(app)
        .post('/v1/ratings')
        .send({ order_id: ORDER_ID, product_id: PRODUCT_ID, rating: 5 })
    );
    expect(response.status).toBe(403);
  });

  it('returns 409 for duplicate ratings', async () => {
    const error = new Error('You have already rated this target');
    error.statusCode = 409;
    createRatingUseCase.execute.mockRejectedValue(error);
    const response = await withAuth(
      request(app).post('/v1/ratings').send({ order_id: ORDER_ID, seller_id: SELLER_ID, rating: 4 })
    );
    expect(response.status).toBe(409);
  });

  it.each([
    ['seller', { seller_id: USER_ID }],
    ['seller', { seller_id: SELLER_ID }],
    ['seller', { product_id: PRODUCT_ID }],
    ['admin', { product_id: PRODUCT_ID }],
    ['admin', { seller_id: SELLER_ID }],
  ])('blocks %s role from rating target %j', async (role, target) => {
    profileRepository.getRoleNames.mockResolvedValue([role]);
    const response = await withAuth(
      request(app)
        .post('/v1/ratings')
        .send({ order_id: ORDER_ID, rating: 5, ...target })
    );
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(createRatingUseCase.execute).not.toHaveBeenCalled();
  });

  it('lists product and seller ratings publicly', async () => {
    getProductRatingsUseCase.execute.mockResolvedValue({
      data: [{ id: 'product-rating', rating: 5 }],
      meta: { timestamp: '2026-11-29T18:35:12.365Z' },
    });
    getSellerRatingsUseCase.execute.mockResolvedValue({
      data: [{ id: 'seller-rating', rating: 4 }],
      meta: { timestamp: '2026-11-29T18:35:12.365Z' },
    });
    const product = await request(app)
      .get(`/v1/products/${PRODUCT_ID}/ratings`)
      .set('X-Timezone', 'America/Bogota');
    const seller = await request(app).get(`/v1/sellers/${SELLER_ID}/ratings`);
    expect(product.status).toBe(200);
    expect(seller.status).toBe(200);
  });

  it('rejects invalid payloads and ids', async () => {
    const invalidPayload = await withAuth(
      request(app).post('/v1/ratings').send({ order_id: ORDER_ID, rating: 6 })
    );
    const invalidProduct = await request(app).get('/v1/products/not-a-uuid/ratings');
    expect(invalidPayload.status).toBe(400);
    expect(invalidProduct.status).toBe(400);
  });
});
