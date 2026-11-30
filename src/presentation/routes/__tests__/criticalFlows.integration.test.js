import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMigratedTestDatabase } from '../../../infrastructure/persistence/__tests__/helpers/migratedTestDatabase.js';

/**
 * End-to-end HTTP integration tests for the three critical Qatu workflows.
 *
 * These tests exercise the real Express app, the real cookie/CSRF middleware,
 * the real route validation and the real PostgreSQL schema (Testcontainers or
 * TEST_DATABASE_URL). Only the external Supabase Auth provider is stubbed:
 * `supabase.auth.getUser()` maps opaque test tokens to seeded auth users. The
 * database, repositories, use cases and business rules are NOT mocked.
 */
vi.mock('../../../infrastructure/config/supabase.js', () => ({
  supabase: {
    auth: {
      getUser: vi.fn(),
    },
  },
}));

const BUYER = {
  id: '10000000-0000-4000-8000-000000000001',
  token: 'e2e-buyer-token',
  csrf: 'a'.repeat(64),
  email: 'buyer.e2e@qatu.test',
  username: 'buyer_e2e',
};

const SELLER = {
  id: '20000000-0000-4000-8000-000000000001',
  token: 'e2e-seller-token',
  csrf: 'b'.repeat(64),
  email: 'seller.e2e@qatu.test',
  username: 'seller_e2e',
};

const OTHER_SELLER = {
  id: '30000000-0000-4000-8000-000000000001',
  token: 'e2e-other-seller-token',
  csrf: 'c'.repeat(64),
  email: 'other.seller.e2e@qatu.test',
  username: 'other_seller_e2e',
};

const AUTH_BY_TOKEN = new Map([
  [BUYER.token, BUYER],
  [SELLER.token, SELLER],
  [OTHER_SELLER.token, OTHER_SELLER],
]);

const CATEGORY_ELECTRONICS = {
  id: '40000000-0000-4000-8000-000000000001',
  name: 'Electronics',
  slug: 'electronics',
};

const CATEGORY_BOOKS = {
  id: '40000000-0000-4000-8000-000000000002',
  name: 'Books',
  slug: 'books',
};

const CATEGORY_INACTIVE = {
  id: '40000000-0000-4000-8000-000000000003',
  name: 'Inactive category',
  slug: 'inactive-category',
};

const PRODUCT_PHONE_ID = '50000000-0000-4000-8000-000000000001';
const PRODUCT_BOOK_ID = '50000000-0000-4000-8000-000000000002';
const PRODUCT_DRAFT_ID = '50000000-0000-4000-8000-000000000003';
const PRODUCT_HIDDEN_ID = '50000000-0000-4000-8000-000000000004';
const PRODUCT_OTHER_SELLER_ID = '50000000-0000-4000-8000-000000000005';
const UNKNOWN_PRODUCT_ID = '50000000-0000-4000-8000-000000000099';
const UNKNOWN_CART_ITEM_ID = '60000000-0000-4000-8000-000000000099';

const SHIPPING_ADDRESS = {
  full_name: 'Aaron Florez',
  phone: '71234567',
  street: '123 Market Street',
  city: 'La Paz',
  state: 'La Paz',
  postal_code: '0000',
  country: 'BO',
};

const CHECKOUT_BODY = {
  shipping_address: SHIPPING_ADDRESS,
  payment_method: 'simulated',
  notes: 'Leave at reception',
};

const VALID_SELLER_PRODUCT = {
  name: 'Handmade Ceramic Mug',
  description: 'Hand-painted ceramic mug made in La Paz.',
  price: 24.5,
  currency: 'USD',
  stock: 12,
  category_id: CATEGORY_ELECTRONICS.id,
  attributes: { color: 'blue', material: 'ceramic' },
};

let app;
let database;
let sequelize;
let supabase;
let previousDatabaseUrl;
let previousPublicRateLimitMax;

/**
 * Adds the session cookies and, for mutating requests, the CSRF header exactly
 * as `client/src/models/api/client.js` does (`credentials: include` +
 * `X-CSRF-Token` read from the non-HttpOnly `csrf_token` cookie).
 *
 * @param {import('supertest').Test} testRequest
 * @param {{ token: string, csrf: string }} account
 * @param {{ csrf?: boolean, csrfToken?: string }} [options]
 */
function withSession(testRequest, account, { csrf = true, csrfToken = account.csrf } = {}) {
  testRequest.set('Cookie', `access_token=${account.token}; csrf_token=${account.csrf}`);
  if (csrf) testRequest.set('X-CSRF-Token', csrfToken);
  return testRequest;
}

async function queryOne(sql, replacements = {}) {
  const [rows] = await sequelize.query(sql, { replacements });
  return rows[0] ?? null;
}

async function insertProduct({
  id,
  sellerId = SELLER.id,
  categoryId = CATEGORY_ELECTRONICS.id,
  name = 'Smartphone Pro',
  slug = 'smartphone-pro',
  description = 'A high-end smartphone.',
  price = 699.99,
  currency = 'USD',
  stock = 10,
  state = 'published',
  primaryImagePath = null,
} = {}) {
  await sequelize.query(
    `INSERT INTO public.products (
       id, seller_id, category_id, name, slug, description, price, currency,
       stock, attributes, primary_image_path, state, published_at
     ) VALUES (
       :id, :sellerId, :categoryId, :name, :slug, :description, :price, :currency,
       :stock, '{}'::jsonb, :primaryImagePath, :state,
       CASE WHEN :state = 'published' THEN NOW() ELSE NULL END
     )`,
    {
      replacements: {
        id,
        sellerId,
        categoryId,
        name,
        slug,
        description,
        price,
        currency,
        stock,
        primaryImagePath,
        state,
      },
    }
  );

  return id;
}

async function insertProductImage({ id, productId, path, altText = 'Product image' }) {
  await sequelize.query(
    `INSERT INTO public.product_images (id, product_id, path, alt_text, position)
     VALUES (:id, :productId, :path, :altText, 0)`,
    { replacements: { id, productId, path, altText } }
  );
  await sequelize.query(
    `UPDATE public.products SET primary_image_path = :path WHERE id = :productId`,
    { replacements: { path, productId } }
  );
}

async function resetDatabase() {
  await sequelize.query(`
    DELETE FROM public.audit_logs;
    DELETE FROM public.outbox_events;
    DELETE FROM public.payments;
    DELETE FROM public.order_items;
    DELETE FROM public.orders;
    DELETE FROM public.cart_items;
    DELETE FROM public.product_images;
    DELETE FROM public.products;
    DELETE FROM public.user_roles;
    DELETE FROM public.profiles;
    DELETE FROM auth.users;
    DELETE FROM public.categories;
  `);

  await sequelize.query(
    `INSERT INTO public.categories (id, name, slug, description, position, is_active) VALUES
       (:electronicsId, :electronicsName, :electronicsSlug, 'Phones, laptops and gadgets.', 1, true),
       (:booksId, :booksName, :booksSlug, 'Books and stationery.', 2, true),
       (:inactiveId, :inactiveName, :inactiveSlug, 'Not shown in the public catalog.', 3, false)`,
    {
      replacements: {
        electronicsId: CATEGORY_ELECTRONICS.id,
        electronicsName: CATEGORY_ELECTRONICS.name,
        electronicsSlug: CATEGORY_ELECTRONICS.slug,
        booksId: CATEGORY_BOOKS.id,
        booksName: CATEGORY_BOOKS.name,
        booksSlug: CATEGORY_BOOKS.slug,
        inactiveId: CATEGORY_INACTIVE.id,
        inactiveName: CATEGORY_INACTIVE.name,
        inactiveSlug: CATEGORY_INACTIVE.slug,
      },
    }
  );

  // `handle_new_user` (installed by the test helper) creates the profile and
  // assigns the default buyer role. Sellers keep the buyer role and add seller.
  await sequelize.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
       (:buyerId, :buyerEmail, :buyerMetadata::jsonb),
       (:sellerId, :sellerEmail, :sellerMetadata::jsonb),
       (:otherSellerId, :otherSellerEmail, :otherSellerMetadata::jsonb)`,
    {
      replacements: {
        buyerId: BUYER.id,
        buyerEmail: BUYER.email,
        buyerMetadata: JSON.stringify({ username: BUYER.username, full_name: 'Buyer E2E' }),
        sellerId: SELLER.id,
        sellerEmail: SELLER.email,
        sellerMetadata: JSON.stringify({ username: SELLER.username, full_name: 'Seller E2E' }),
        otherSellerId: OTHER_SELLER.id,
        otherSellerEmail: OTHER_SELLER.email,
        otherSellerMetadata: JSON.stringify({
          username: OTHER_SELLER.username,
          full_name: 'Other Seller E2E',
        }),
      },
    }
  );

  await sequelize.query(
    `INSERT INTO public.user_roles (profile_id, role_id)
     SELECT account_id, r.id
     FROM (
       VALUES (CAST(:sellerId AS uuid)), (CAST(:otherSellerId AS uuid))
     ) AS accounts(account_id)
     CROSS JOIN public.roles r
     WHERE r.name = 'seller'
     ON CONFLICT (profile_id, role_id) DO NOTHING`,
    { replacements: { sellerId: SELLER.id, otherSellerId: OTHER_SELLER.id } }
  );
}

beforeAll(async () => {
  database = await createMigratedTestDatabase('critical_http_flows');
  ({ sequelize } = database);

  // Point the global Sequelize instance at the migrated test database before
  // importing app.js. All repositories used by the routers are still injected
  // explicitly with this same connection.
  const config = sequelize.config;
  const credentials = `${encodeURIComponent(config.username)}:${encodeURIComponent(
    config.password ?? ''
  )}`;
  previousDatabaseUrl = process.env.DATABASE_URL;
  previousPublicRateLimitMax = process.env.PUBLIC_RATE_LIMIT_MAX;
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = `postgresql://${credentials}@${config.host}:${config.port}/${config.database}`;
  process.env.PUBLIC_RATE_LIMIT_MAX = '10000';

  const [
    { createApp },
    { supabase: supabaseMock },
    { ProductRepository },
    { CategoryRepository },
    { CartRepository },
    { OrderRepository },
    { PaymentRepository },
    { OutboxRepository },
    { ProfileRepository },
    { AuditLogRepository },
    { SequelizeTransactionManager },
    { InventoryService },
    { OrderPricingService },
    { CreateOrderUseCase },
    { RecordAuditEventUseCase },
    { createProductRouter },
    { createCategoryRouter },
    { createCartRouter },
    { createOrderRouter },
    { createSellerProductsRouter },
  ] = await Promise.all([
    import('../../../app.js'),
    import('../../../infrastructure/config/supabase.js'),
    import('../../../infrastructure/persistence/repositories/ProductRepository.js'),
    import('../../../infrastructure/persistence/repositories/CategoryRepository.js'),
    import('../../../infrastructure/persistence/repositories/CartRepository.js'),
    import('../../../infrastructure/persistence/repositories/OrderRepository.js'),
    import('../../../infrastructure/persistence/repositories/PaymentRepository.js'),
    import('../../../infrastructure/persistence/repositories/OutboxRepository.js'),
    import('../../../infrastructure/persistence/repositories/ProfileRepository.js'),
    import('../../../infrastructure/persistence/repositories/AuditLogRepository.js'),
    import('../../../infrastructure/persistence/SequelizeTransactionManager.js'),
    import('../../../domain/services/InventoryService.js'),
    import('../../../domain/services/OrderPricingService.js'),
    import('../../../application/use-cases/CreateOrderUseCase.js'),
    import('../../../application/use-cases/RecordAuditEventUseCase.js'),
    import('../productRoutes.js'),
    import('../categoryRoutes.js'),
    import('../cartRoutes.js'),
    import('../orderRoutes.js'),
    import('../sellerProductsRoutes.js'),
  ]);

  supabase = supabaseMock;
  supabase.auth.getUser.mockImplementation(async (token) => {
    const account = AUTH_BY_TOKEN.get(token);
    if (!account) {
      return { data: { user: null }, error: { message: 'invalid token' } };
    }
    return {
      data: {
        user: {
          id: account.id,
          email: account.email,
          role: 'authenticated',
          user_metadata: { role: 'buyer' },
        },
      },
      error: null,
    };
  });

  const productRepository = new ProductRepository({ db: sequelize });
  const categoryRepository = new CategoryRepository({ db: sequelize });
  const cartRepository = new CartRepository({ db: sequelize });
  const orderRepository = new OrderRepository({ db: sequelize });
  const paymentRepository = new PaymentRepository({ db: sequelize });
  const outboxRepository = new OutboxRepository({ db: sequelize });
  const profileRepository = new ProfileRepository({ db: sequelize });

  const recordAuditEventUseCase = new RecordAuditEventUseCase({
    auditLogRepository: new AuditLogRepository({ db: sequelize }),
    // The file sink is operational telemetry, not business persistence. Keep
    // tests hermetic; the authoritative audit sink remains the real DB table.
    auditFileSink: { write: vi.fn().mockResolvedValue(undefined) },
  });

  const createOrderUseCase = new CreateOrderUseCase({
    transactionManager: new SequelizeTransactionManager({ db: sequelize }),
    cartRepository,
    inventoryService: new InventoryService({ productRepository }),
    pricingService: new OrderPricingService(),
    orderRepository,
    paymentRepository,
    outboxRepository,
    profileRepository,
    recordAuditEventUseCase,
  });

  app = createApp({
    productRoutes: createProductRouter({ productRepository, profileRepository }),
    categoryRoutes: createCategoryRouter({ categoryRepository }),
    cartRoutes: createCartRouter({ cartRepository, productRepository, profileRepository }),
    orderRoutes: createOrderRouter({
      orderRepository,
      profileRepository,
      createOrderUseCase,
      recordAuditEventUseCase,
    }),
    sellerProductRoutes: createSellerProductsRouter({ productRepository, profileRepository }),
    recordAuditEventUseCase,
  });
}, 120_000);

afterAll(async () => {
  await database?.close();
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;
  if (previousPublicRateLimitMax === undefined) delete process.env.PUBLIC_RATE_LIMIT_MAX;
  else process.env.PUBLIC_RATE_LIMIT_MAX = previousPublicRateLimitMax;
});

beforeEach(async () => {
  await resetDatabase();
});

describe('Flujo 1 — Exploración de catálogo y detalle de producto', () => {
  it('GET /v1/categories lists only active categories with pagination metadata', async () => {
    const res = await request(app).get('/v1/categories');

    expect(res.status).toBe(200);
    expect(res.body.data.map((category) => category.slug)).toEqual([
      CATEGORY_ELECTRONICS.slug,
      CATEGORY_BOOKS.slug,
    ]);
    expect(res.body.meta).toMatchObject({
      page: 1,
      per_page: 20,
      total: 2,
      total_pages: 1,
    });
  });

  it('GET /v1/products returns only published products and applies category/price filters', async () => {
    await insertProduct({
      id: PRODUCT_PHONE_ID,
      name: 'Smartphone Pro',
      slug: 'smartphone-pro',
      price: 699.99,
      stock: 10,
    });
    await insertProduct({
      id: PRODUCT_BOOK_ID,
      categoryId: CATEGORY_BOOKS.id,
      name: 'Clean Architecture',
      slug: 'clean-architecture',
      price: 39.99,
      stock: 5,
    });
    await insertProduct({
      id: PRODUCT_DRAFT_ID,
      name: 'Smartphone Pro (draft)',
      slug: 'smartphone-pro-draft',
      price: 499.99,
      state: 'draft',
    });
    await insertProduct({
      id: PRODUCT_HIDDEN_ID,
      name: 'Smartphone Pro (unpublished)',
      slug: 'smartphone-pro-unpublished',
      price: 399.99,
      state: 'unpublished',
    });

    const res = await request(app).get('/v1/products').query({
      category_id: CATEGORY_ELECTRONICS.id,
      min_price: 100,
      max_price: 800,
      page: 1,
      limit: 10,
      sort_by: 'price',
      sort_order: 'asc',
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: PRODUCT_PHONE_ID,
      name: 'Smartphone Pro',
      state: 'published',
      price: 699.99,
    });
    expect(res.body.meta).toMatchObject({
      page: 1,
      per_page: 10,
      total: 1,
      total_pages: 1,
    });

    const searchRes = await request(app)
      .get('/v1/products')
      .query({ search: 'Smartphone Pro', limit: 100 });

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.map((product) => product.id)).toEqual([PRODUCT_PHONE_ID]);
    expect(searchRes.body.data.some((product) => product.state !== 'published')).toBe(false);
  });

  it('GET /v1/products/:id returns the detail with seller, category and images', async () => {
    const imagePath = `product-images/${PRODUCT_PHONE_ID}/main.webp`;
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });
    await insertProductImage({
      id: '70000000-0000-4000-8000-000000000001',
      productId: PRODUCT_PHONE_ID,
      path: imagePath,
    });

    const res = await request(app).get(`/v1/products/${PRODUCT_PHONE_ID}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: PRODUCT_PHONE_ID,
      seller_id: SELLER.id,
      name: 'Smartphone Pro',
      state: 'published',
      price: 699.99,
      stock: 10,
      seller: { id: SELLER.id, username: SELLER.username },
      category: { id: CATEGORY_ELECTRONICS.id, name: CATEGORY_ELECTRONICS.name },
    });
    expect(res.body.data.images).toHaveLength(1);
    expect(res.body.data.images[0].path).toMatch(new RegExp(`${imagePath}$`));
    expect(res.body.data.primary_image_path).toMatch(new RegExp(`${imagePath}$`));
    expect(res.body.meta.timestamp).toBeDefined();
  });

  it('GET /v1/products/:id/images returns the product gallery with resolved URLs', async () => {
    const imagePath = `product-images/${PRODUCT_PHONE_ID}/gallery-1.webp`;
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });
    await insertProductImage({
      id: '70000000-0000-4000-8000-000000000003',
      productId: PRODUCT_PHONE_ID,
      path: imagePath,
    });

    const res = await request(app).get(`/v1/products/${PRODUCT_PHONE_ID}/images`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      product_id: PRODUCT_PHONE_ID,
      alt_text: 'Product image',
      position: 0,
    });
    expect(res.body.data[0].path).toMatch(new RegExp(`${imagePath}$`));
  });

  it('returns 400 for a malformed UUID on the images sub-resource (unlike the detail route)', async () => {
    const res = await request(app).get('/v1/products/not-a-uuid/images');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toBe('productId must be a valid UUID');
  });

  it('exposes the image gallery of a draft product publicly (detected inconsistency)', async () => {
    const imagePath = `product-images/${PRODUCT_DRAFT_ID}/draft.webp`;
    await insertProduct({ id: PRODUCT_DRAFT_ID, name: 'Secret Draft', state: 'draft' });
    await insertProductImage({
      id: '70000000-0000-4000-8000-000000000004',
      productId: PRODUCT_DRAFT_ID,
      path: imagePath,
    });

    // The product detail is hidden (404) but its gallery is still reachable
    // without authentication. Asserted here to document the current contract.
    const detailRes = await request(app).get(`/v1/products/${PRODUCT_DRAFT_ID}`);
    expect(detailRes.status).toBe(404);

    const imagesRes = await request(app).get(`/v1/products/${PRODUCT_DRAFT_ID}/images`);
    expect(imagesRes.status).toBe(200);
    expect(imagesRes.body.data).toHaveLength(1);
  });

  it('returns 404 for a valid UUID that does not exist', async () => {
    const res = await request(app).get(`/v1/products/${UNKNOWN_PRODUCT_ID}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(res.body.error.message).toBe('Product not found');
  });

  it('hides draft and unpublished products from anonymous catalog/detail requests', async () => {
    await insertProduct({
      id: PRODUCT_DRAFT_ID,
      name: 'Secret Draft',
      slug: 'secret-draft',
      state: 'draft',
    });
    await insertProduct({
      id: PRODUCT_HIDDEN_ID,
      name: 'Hidden Product',
      slug: 'hidden-product',
      state: 'unpublished',
    });

    const draftDetail = await request(app).get(`/v1/products/${PRODUCT_DRAFT_ID}`);
    expect(draftDetail.status).toBe(404);
    expect(draftDetail.body.error.code).toBe('PRODUCT_NOT_FOUND');

    const hiddenDetail = await request(app).get(`/v1/products/${PRODUCT_HIDDEN_ID}`);
    expect(hiddenDetail.status).toBe(404);
    expect(hiddenDetail.body.error.code).toBe('PRODUCT_NOT_FOUND');

    const ownerDraft = await withSession(
      request(app).get(`/v1/products/${PRODUCT_DRAFT_ID}`),
      SELLER
    );
    expect(ownerDraft.status).toBe(200);
    expect(ownerDraft.body.data.state).toBe('draft');

    const list = await request(app).get('/v1/products');
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(0);
    expect(list.body.data).toEqual([]);
  });

  it('returns 404 for a malformed product UUID (documented contract: not found)', async () => {
    const res = await request(app).get('/v1/products/not-a-uuid');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND');
  });

  it.each([
    ['page below 1', { page: 0 }, 'page'],
    ['limit above 100', { limit: 101 }, 'limit'],
    ['invalid category UUID', { category_id: 'not-a-uuid' }, 'category_id'],
    ['non-numeric price', { min_price: 'abc' }, 'min_price'],
  ])('rejects invalid catalog pagination/filter: %s', async (_name, query, field) => {
    const res = await request(app).get('/v1/products').query(query);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })])
    );
  });

  it('rejects invalid category pagination', async () => {
    const res = await request(app).get('/v1/categories').query({ limit: 0 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'limit' })])
    );
  });
});

describe('Flujo 2 — Carrito y checkout completo', () => {
  it('adds, updates, reads the cart, checks out, and persists the order/stock/cart state', async () => {
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });

    const addRes = await withSession(request(app).post('/v1/cart/items'), BUYER).send({
      product_id: PRODUCT_PHONE_ID,
      quantity: 2,
    });

    expect(addRes.status).toBe(201);
    expect(addRes.body.data).toMatchObject({
      user_id: BUYER.id,
      product_id: PRODUCT_PHONE_ID,
      quantity: 2,
    });
    const cartItemId = addRes.body.data.id;
    expect(cartItemId).toBeTruthy();

    const updateRes = await withSession(
      request(app).patch(`/v1/cart/items/${cartItemId}`),
      BUYER
    ).send({ quantity: 3 });

    expect(updateRes.status).toBe(200);
    // Contract note: PATCH /v1/cart/items/:id serializes the raw `CartItem`
    // entity (camelCase) while POST /v1/cart/items and GET /v1/cart return the
    // snake_case `CartItemDTO` documented in `docs/paths/cart.yaml`. The
    // assertion follows the observed API so the suite documents the mismatch.
    expect(updateRes.body.data).toMatchObject({
      id: cartItemId,
      productId: PRODUCT_PHONE_ID,
      quantity: 3,
    });

    const cartRes = await withSession(request(app).get('/v1/cart'), BUYER).query({
      include: 'product',
    });

    expect(cartRes.status).toBe(200);
    expect(cartRes.body.data).toHaveLength(1);
    expect(cartRes.body.data[0]).toMatchObject({
      id: cartItemId,
      product_id: PRODUCT_PHONE_ID,
      quantity: 3,
      product: {
        id: PRODUCT_PHONE_ID,
        price: 699.99,
        stock: 10,
      },
    });

    const orderRes = await withSession(request(app).post('/v1/orders'), BUYER).send(CHECKOUT_BODY);

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data).toMatchObject({
      buyer_id: BUYER.id,
      status: 'pending',
      currency: 'USD',
      subtotal: 2099.97,
      shipping_cost: 0,
      tax: 0,
      total: 2099.97,
      shipping_address: { ...SHIPPING_ADDRESS, country: 'BO' },
    });
    expect(orderRes.body.data.order_number).toMatch(/^ORD-\d{8}$/);
    expect(orderRes.body.data.items).toHaveLength(1);
    expect(orderRes.body.data.items[0]).toMatchObject({
      product_id: PRODUCT_PHONE_ID,
      product_name: 'Smartphone Pro',
      quantity: 3,
      unit_price: 699.99,
      subtotal: 2099.97,
    });

    const orderId = orderRes.body.data.id;
    const getOrderRes = await withSession(request(app).get(`/v1/orders/${orderId}`), BUYER);

    expect(getOrderRes.status).toBe(200);
    expect(getOrderRes.body.data.id).toBe(orderId);
    expect(getOrderRes.body.data.total).toBe(2099.97);
    expect(getOrderRes.body.data.items).toHaveLength(1);

    const productRow = await queryOne('SELECT stock FROM public.products WHERE id = :productId', {
      productId: PRODUCT_PHONE_ID,
    });
    expect(Number(productRow.stock)).toBe(7);

    const cartCount = await queryOne(
      'SELECT COUNT(*)::int AS count FROM public.cart_items WHERE user_id = :userId',
      { userId: BUYER.id }
    );
    expect(cartCount.count).toBe(0);

    const orderRow = await queryOne(
      'SELECT status, subtotal, shipping_cost, tax, total FROM public.orders WHERE id = :orderId',
      { orderId }
    );
    expect(orderRow.status).toBe('pending');
    expect(Number(orderRow.subtotal)).toBe(2099.97);
    expect(Number(orderRow.shipping_cost)).toBe(0);
    expect(Number(orderRow.tax)).toBe(0);
    expect(Number(orderRow.total)).toBe(2099.97);

    const itemRow = await queryOne(
      'SELECT quantity, unit_price, subtotal FROM public.order_items WHERE order_id = :orderId',
      { orderId }
    );
    expect(itemRow.quantity).toBe(3);
    expect(Number(itemRow.unit_price)).toBe(699.99);
    expect(Number(itemRow.subtotal)).toBe(2099.97);

    const paymentRow = await queryOne(
      'SELECT status, amount FROM public.payments WHERE order_id = :orderId',
      { orderId }
    );
    expect(paymentRow.status).toBe('pending');
    expect(Number(paymentRow.amount)).toBe(2099.97);

    const outboxCount = await queryOne(
      `SELECT COUNT(*)::int AS count FROM public.outbox_events
       WHERE aggregate_id = :orderId`,
      { orderId }
    );
    expect(outboxCount.count).toBe(1);
  });

  it('rejects adding more units than the available stock (422 INSUFFICIENT_STOCK)', async () => {
    await insertProduct({ id: PRODUCT_BOOK_ID, price: 19.99, stock: 2 });

    const res = await withSession(request(app).post('/v1/cart/items'), BUYER).send({
      product_id: PRODUCT_BOOK_ID,
      quantity: 3,
    });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.error.message).toContain('Insufficient stock');

    const cartCount = await queryOne(
      'SELECT COUNT(*)::int AS count FROM public.cart_items WHERE user_id = :userId',
      { userId: BUYER.id }
    );
    expect(cartCount.count).toBe(0);
  });

  it('rejects checkout with an empty cart (422 EMPTY_CART)', async () => {
    const res = await withSession(request(app).post('/v1/orders'), BUYER).send(CHECKOUT_BODY);

    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({
      code: 'EMPTY_CART',
      message: 'Your cart is empty',
    });
  });

  it('rejects checkout when required shipping fields are missing (400 VALIDATION_ERROR)', async () => {
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });
    await withSession(request(app).post('/v1/cart/items'), BUYER).send({
      product_id: PRODUCT_PHONE_ID,
      quantity: 1,
    });

    const res = await withSession(request(app).post('/v1/orders'), BUYER).send({
      shipping_address: {
        full_name: 'Aaron Florez',
        phone: '71234567',
        city: 'La Paz',
        country: 'BO',
      },
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'shipping_address.street' })])
    );
  });

  it('rejects quantity <= 0 on cart mutations (400 VALIDATION_ERROR)', async () => {
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });

    const addRes = await withSession(request(app).post('/v1/cart/items'), BUYER).send({
      product_id: PRODUCT_PHONE_ID,
      quantity: 0,
    });
    expect(addRes.status).toBe(400);
    expect(addRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(addRes.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'quantity' })])
    );

    const patchRes = await withSession(
      request(app).patch(`/v1/cart/items/${UNKNOWN_CART_ITEM_ID}`),
      BUYER
    ).send({ quantity: -1 });
    expect(patchRes.status).toBe(400);
    expect(patchRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(patchRes.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'quantity' })])
    );
  });

  it('rejects cookie-authenticated mutations without a valid CSRF token (403)', async () => {
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });

    const missingRes = await withSession(request(app).post('/v1/cart/items'), BUYER, {
      csrf: false,
    }).send({ product_id: PRODUCT_PHONE_ID, quantity: 1 });

    expect(missingRes.status).toBe(403);
    expect(missingRes.body.error.code).toBe('INVALID_CSRF_TOKEN');

    const mismatchRes = await withSession(request(app).post('/v1/cart/items'), BUYER, {
      csrfToken: 'd'.repeat(64),
    }).send({ product_id: PRODUCT_PHONE_ID, quantity: 1 });

    expect(mismatchRes.status).toBe(403);
    expect(mismatchRes.body.error.code).toBe('INVALID_CSRF_TOKEN');

    const cartCount = await queryOne(
      'SELECT COUNT(*)::int AS count FROM public.cart_items WHERE user_id = :userId',
      { userId: BUYER.id }
    );
    expect(cartCount.count).toBe(0);
  });

  it('rejects unauthenticated cart/checkout requests (401)', async () => {
    await insertProduct({ id: PRODUCT_PHONE_ID, price: 699.99, stock: 10 });

    const addRes = await request(app)
      .post('/v1/cart/items')
      .send({ product_id: PRODUCT_PHONE_ID, quantity: 1 });
    expect(addRes.status).toBe(401);
    expect(addRes.body.error.code).toBe('UNAUTHORIZED');

    const cartRes = await request(app).get('/v1/cart');
    expect(cartRes.status).toBe(401);
    expect(cartRes.body.error.code).toBe('UNAUTHORIZED');

    const orderRes = await request(app).post('/v1/orders').send(CHECKOUT_BODY);
    expect(orderRes.status).toBe(401);
    expect(orderRes.body.error.code).toBe('UNAUTHORIZED');
  });
});

describe('Flujo 3 — Ciclo de vida de producto como vendedor', () => {
  it('creates, edits, publishes, lists publicly, and unpublishes a seller product', async () => {
    const createRes = await withSession(request(app).post('/v1/products'), SELLER).send(
      VALID_SELLER_PRODUCT
    );

    expect(createRes.status).toBe(201);
    expect(createRes.body.data).toMatchObject({
      seller_id: SELLER.id,
      name: VALID_SELLER_PRODUCT.name,
      slug: 'handmade-ceramic-mug',
      price: 24.5,
      stock: 12,
      state: 'draft',
      category_id: CATEGORY_ELECTRONICS.id,
      attributes: VALID_SELLER_PRODUCT.attributes,
    });
    const productId = createRes.body.data.id;
    expect(productId).toBeTruthy();

    const updateRes = await withSession(
      request(app).patch(`/v1/products/${productId}`),
      SELLER
    ).send({
      name: 'Handmade Ceramic Mug XL',
      description: 'Updated description',
      price: 29.99,
      stock: 8,
    });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data).toMatchObject({
      id: productId,
      name: 'Handmade Ceramic Mug XL',
      description: 'Updated description',
      price: 29.99,
      stock: 8,
      state: 'draft',
    });

    const imagePath = `product-images/${productId}/main.webp`;
    await insertProductImage({
      id: '70000000-0000-4000-8000-000000000002',
      productId,
      path: imagePath,
    });

    const publishRes = await withSession(
      request(app).patch(`/v1/products/${productId}/publish`),
      SELLER
    );

    expect(publishRes.status).toBe(200);
    expect(publishRes.body.data).toMatchObject({ id: productId, state: 'published' });
    expect(publishRes.body.data.published_at).toBeTruthy();

    const publicListRes = await request(app)
      .get('/v1/products')
      .query({ search: 'Handmade Ceramic Mug XL' });

    expect(publicListRes.status).toBe(200);
    expect(publicListRes.body.data.map((product) => product.id)).toContain(productId);
    expect(publicListRes.body.meta.total).toBeGreaterThanOrEqual(1);

    const sellerListRes = await withSession(request(app).get('/v1/seller/products'), SELLER).query({
      status: 'published',
    });

    expect(sellerListRes.status).toBe(200);
    expect(sellerListRes.body.data.map((product) => product.id)).toContain(productId);

    const unpublishRes = await withSession(
      request(app).patch(`/v1/products/${productId}/unpublish`),
      SELLER
    );

    expect(unpublishRes.status).toBe(200);
    expect(unpublishRes.body.data).toMatchObject({ id: productId, state: 'unpublished' });

    const publicAfterUnpublish = await request(app)
      .get('/v1/products')
      .query({ search: 'Handmade Ceramic Mug XL' });
    expect(publicAfterUnpublish.status).toBe(200);
    expect(publicAfterUnpublish.body.data.map((product) => product.id)).not.toContain(productId);

    const anonymousDetail = await request(app).get(`/v1/products/${productId}`);
    expect(anonymousDetail.status).toBe(404);
    expect(anonymousDetail.body.error.code).toBe('PRODUCT_NOT_FOUND');

    const ownerDetail = await withSession(request(app).get(`/v1/products/${productId}`), SELLER);
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.body.data.state).toBe('unpublished');
  });

  it('forbids a buyer (no seller role) from creating or publishing products (403)', async () => {
    await insertProduct({ id: PRODUCT_DRAFT_ID, state: 'draft' });

    const createRes = await withSession(request(app).post('/v1/products'), BUYER).send(
      VALID_SELLER_PRODUCT
    );

    expect(createRes.status).toBe(403);
    expect(createRes.body.error.code).toBe('FORBIDDEN');
    expect(createRes.body.error.message).toBe('Seller role required');

    const publishRes = await withSession(
      request(app).patch(`/v1/products/${PRODUCT_DRAFT_ID}/publish`),
      BUYER
    );

    expect(publishRes.status).toBe(403);
    expect(publishRes.body.error.code).toBe('FORBIDDEN');
    expect(publishRes.body.error.message).toBe('Seller role required');
  });

  it('forbids a seller from modifying or publishing another seller product (403)', async () => {
    await insertProduct({
      id: PRODUCT_OTHER_SELLER_ID,
      sellerId: SELLER.id,
      name: 'Seller-owned product',
      slug: 'seller-owned-product',
      state: 'draft',
    });

    const updateRes = await withSession(
      request(app).patch(`/v1/products/${PRODUCT_OTHER_SELLER_ID}`),
      OTHER_SELLER
    ).send({ price: 1 });

    expect(updateRes.status).toBe(403);
    expect(updateRes.body.error.code).toBe('FORBIDDEN');
    expect(updateRes.body.error.message).toBe('You do not own this product');

    const publishRes = await withSession(
      request(app).patch(`/v1/products/${PRODUCT_OTHER_SELLER_ID}/publish`),
      OTHER_SELLER
    );

    expect(publishRes.status).toBe(403);
    expect(publishRes.body.error.code).toBe('FORBIDDEN');
    expect(publishRes.body.error.message).toBe('You do not own this product');
  });

  it('rejects product creation with missing required fields (400 VALIDATION_ERROR)', async () => {
    const res = await withSession(request(app).post('/v1/products'), SELLER).send({
      description: 'Missing name, price and category',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'name' }),
        expect.objectContaining({ field: 'price' }),
        expect.objectContaining({ field: 'category_id' }),
      ])
    );
  });

  it('rejects negative price/stock on create and update (400 VALIDATION_ERROR)', async () => {
    const createRes = await withSession(request(app).post('/v1/products'), SELLER).send({
      ...VALID_SELLER_PRODUCT,
      price: -10,
      stock: -1,
    });

    expect(createRes.status).toBe(400);
    expect(createRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(createRes.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'price' }),
        expect.objectContaining({ field: 'stock' }),
      ])
    );

    await insertProduct({ id: PRODUCT_DRAFT_ID, state: 'draft' });

    const updateRes = await withSession(
      request(app).patch(`/v1/products/${PRODUCT_DRAFT_ID}`),
      SELLER
    ).send({ price: -1, stock: -5 });

    expect(updateRes.status).toBe(400);
    expect(updateRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(updateRes.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'price' }),
        expect.objectContaining({ field: 'stock' }),
      ])
    );
  });

  it('rejects empty product updates and malformed product UUIDs (400)', async () => {
    await insertProduct({ id: PRODUCT_DRAFT_ID, state: 'draft' });

    const emptyRes = await withSession(
      request(app).patch(`/v1/products/${PRODUCT_DRAFT_ID}`),
      SELLER
    ).send({});

    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

    const malformedRes = await withSession(
      request(app).patch('/v1/products/not-a-uuid'),
      SELLER
    ).send({ price: 10 });

    expect(malformedRes.status).toBe(400);
    expect(malformedRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(malformedRes.body.error.message).toBe('productId must be a valid UUID');
  });

  it('returns 422 IMAGE_REQUIRED when publishing a product without an image', async () => {
    await insertProduct({ id: PRODUCT_DRAFT_ID, state: 'draft' });

    const res = await withSession(
      request(app).patch(`/v1/products/${PRODUCT_DRAFT_ID}/publish`),
      SELLER
    );

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IMAGE_REQUIRED');
    expect(res.body.error.message).toBe(
      'A product must have at least one image before being published'
    );
  });
});
