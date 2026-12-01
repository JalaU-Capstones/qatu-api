import { URL } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { QueryTypes, Sequelize } from 'sequelize';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateNotificationFromEventUseCase } from '../../../application/use-cases/CreateNotificationFromEventUseCase.js';
import { CreateRatingUseCase } from '../../../application/use-cases/CreateRatingUseCase.js';
import { GetProductRatingsUseCase } from '../../../application/use-cases/GetProductRatingsUseCase.js';
import { GetSellerRatingsUseCase } from '../../../application/use-cases/GetSellerRatingsUseCase.js';
import { RatingEligibilityService } from '../../../domain/services/RatingEligibilityService.js';
import { supabase } from '../../../infrastructure/config/supabase.js';
import { SequelizeTransactionManager } from '../../../infrastructure/persistence/SequelizeTransactionManager.js';
import { OutboxRepository } from '../../../infrastructure/persistence/repositories/OutboxRepository.js';
import { RatingRepository } from '../../../infrastructure/persistence/repositories/RatingRepository.js';
import { createApp } from '../../../app.js';
import { createRatingRouter } from '../ratingRoutes.js';

vi.mock('../../../infrastructure/config/supabase.js', () => ({
  supabase: { auth: { getUser: vi.fn() } },
}));

const BUYER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const SELLER_ID = 'b1f0cd00-0d1c-4ef9-cc7e-7cc0ce491b22';
const OTHER_SELLER_ID = 'c2a1de11-1e2d-4fa0-dd8f-8dd1df502c33';
const PRODUCT_ID = '7e2b9a6c-1f2d-4b6e-8c3a-9d5f1e2a4b7c';
const OTHER_PRODUCT_ID = '8f3c0b7d-2a3e-4c7f-9d4b-0e6f2a3b5c8d';
const PRODUCT_ORDER_ID = '9d1e2f3a-4b5c-6d7e-8f9a-0b1c2d3e4f5a';
const SELLER_ORDER_ID = 'a1e2f3a4-5b6c-4d7e-8f9a-0b1c2d3e4f5a';
const TOKEN = 'rating-integration-token';

const SCHEMA_SQL = `
  create schema auth;
  create function auth.uid() returns uuid
    language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  do $$ begin
    create role authenticated;
  exception when duplicate_object then null;
  end $$;
  create table public.profiles (
    id uuid primary key,
    updated_at timestamptz not null default now()
  );
  create table public.roles (
    id smallint primary key,
    name text not null unique
  );
  insert into public.roles (id, name) values (1, 'buyer'), (2, 'seller'), (3, 'admin');
  create table public.user_roles (
    profile_id uuid not null references public.profiles(id),
    role_id smallint not null references public.roles(id),
    primary key (profile_id, role_id)
  );
  create table public.products (
    id uuid primary key,
    seller_id uuid not null references public.profiles(id),
    average_rating numeric(3, 2) not null default 0,
    ratings_count integer not null default 0,
    updated_at timestamptz not null default now()
  );
  create table public.ratings (
    id uuid primary key default gen_random_uuid(),
    buyer_id uuid not null,
    order_id uuid not null,
    product_id uuid,
    seller_id uuid,
    rating smallint not null check (rating between 1 and 5),
    title text,
    comment text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint ratings_target_check check (product_id is not null or seller_id is not null)
  );
  create unique index idx_ratings_unique_product
    on public.ratings (buyer_id, product_id) where product_id is not null;
  create unique index idx_ratings_unique_seller
    on public.ratings (buyer_id, seller_id) where seller_id is not null;
  alter table public.ratings enable row level security;
  create policy "Test buyer insert access" on public.ratings
    for insert to authenticated
    with check (buyer_id = (select auth.uid()));
  grant select on public.roles, public.user_roles to authenticated;
  grant insert on public.ratings to authenticated;
  create table public.outbox_events (
    id uuid primary key default gen_random_uuid(),
    event_type text not null,
    aggregate_type text not null,
    aggregate_id uuid not null,
    routing_key text not null,
    payload jsonb not null,
    status text not null default 'pending'
  );
`;

const ratingsAverageMigration = (
  await import('../../../infrastructure/persistence/migrations/20261129150000-add-seller-rating-averages.js')
).default;
const buyerInsertPolicyMigration = (
  await import('../../../infrastructure/persistence/migrations/20261129160000-restrict-rating-inserts-to-buyers.js')
).default;

describe('Rating HTTP and persistence integration', () => {
  let container;
  let adminSequelize;
  let isolatedDbName;
  let sequelize;
  let ratingRepository;
  let outboxRepository;
  let profileRepository;
  let productRepository;
  let orderRepository;
  let orders;
  let roles;
  let notifications;
  let app;

  beforeAll(async () => {
    if (process.env.TEST_DATABASE_URL) {
      // CI: use the Postgres service instead of Testcontainers (no Docker in the runner)
      const baseUrl = new URL(process.env.TEST_DATABASE_URL);
      const originalDb = baseUrl.pathname.replace(/^\//, '') || 'postgres';
      isolatedDbName = `${originalDb}_ratings`;
      const adminUrl = new URL(process.env.TEST_DATABASE_URL);
      adminUrl.pathname = '/postgres';
      adminSequelize = new Sequelize(adminUrl.toString(), { logging: false });
      await adminSequelize.query(`drop database if exists "${isolatedDbName}" with (force);`);
      await adminSequelize.query(`create database "${isolatedDbName}";`);
      const targetUrl = new URL(process.env.TEST_DATABASE_URL);
      targetUrl.pathname = `/${isolatedDbName}`;
      sequelize = new Sequelize(targetUrl.toString(), { logging: false });
    } else {
      container = await new PostgreSqlContainer('postgres:17-alpine')
        .withDatabase('qatu_ratings_test')
        .withUsername('test')
        .withPassword('test')
        .start();
      sequelize = new Sequelize(container.getConnectionUri(), { logging: false });
    }
    await sequelize.query('create extension if not exists pgcrypto');
    await sequelize.query(SCHEMA_SQL);
    await ratingsAverageMigration.up(sequelize.getQueryInterface());
    await buyerInsertPolicyMigration.up(sequelize.getQueryInterface());
    ratingRepository = new RatingRepository({ db: sequelize });
    outboxRepository = new OutboxRepository({ db: sequelize });
  }, 60000);

  afterAll(async () => {
    await sequelize?.close();
    if (adminSequelize) {
      try {
        await adminSequelize.query(`drop database if exists "${isolatedDbName}" with (force);`);
      } finally {
        await adminSequelize.close();
      }
    }
    await container?.stop();
  });

  beforeEach(async () => {
    await sequelize.query(
      'truncate public.outbox_events, public.ratings, public.products, public.profiles cascade'
    );
    await sequelize.query(
      `insert into public.profiles (id) values (:buyerId), (:sellerId), (:otherSellerId);
       insert into public.products (id, seller_id) values (:productId, :sellerId), (:otherProductId, :otherSellerId)`,
      {
        replacements: {
          buyerId: BUYER_ID,
          sellerId: SELLER_ID,
          otherSellerId: OTHER_SELLER_ID,
          productId: PRODUCT_ID,
          otherProductId: OTHER_PRODUCT_ID,
        },
      }
    );
    await sequelize.query(
      `insert into public.user_roles (profile_id, role_id)
       values (:buyerId, 1), (:sellerId, 2), (:otherSellerId, 2)`,
      {
        replacements: {
          buyerId: BUYER_ID,
          sellerId: SELLER_ID,
          otherSellerId: OTHER_SELLER_ID,
        },
      }
    );

    orders = new Map([
      [
        PRODUCT_ORDER_ID,
        {
          id: PRODUCT_ORDER_ID,
          buyerId: BUYER_ID,
          status: 'delivered',
          items: [{ productId: PRODUCT_ID }],
        },
      ],
      [
        SELLER_ORDER_ID,
        {
          id: SELLER_ORDER_ID,
          buyerId: BUYER_ID,
          status: 'delivered',
          items: [{ productId: PRODUCT_ID }],
        },
      ],
    ]);
    roles = new Map([
      [BUYER_ID, ['buyer']],
      [SELLER_ID, ['seller']],
      [OTHER_SELLER_ID, ['seller']],
    ]);
    notifications = [];
    profileRepository = {
      getRoleNames: vi.fn(async (id) => roles.get(id) || []),
      findById: vi.fn(async (id) => {
        const rows = await sequelize.query('select id from public.profiles where id = :id', {
          replacements: { id },
          type: QueryTypes.SELECT,
        });
        return rows[0] || null;
      }),
    };
    productRepository = {
      findById: vi.fn(async (id) => {
        const rows = await sequelize.query(
          'select id, seller_id from public.products where id = :id',
          { replacements: { id }, type: QueryTypes.SELECT }
        );
        return rows[0] || null;
      }),
    };
    orderRepository = {
      findById: vi.fn(async (id) => orders.get(id) || null),
    };

    const eligibilityService = new RatingEligibilityService({
      orderRepository,
      productRepository,
      profileRepository,
    });
    const createRatingUseCase = new CreateRatingUseCase({
      transactionManager: new SequelizeTransactionManager({ db: sequelize }),
      ratingRepository,
      productRepository,
      profileRepository,
      outboxRepository,
      eligibilityService,
    });
    const notificationUseCase = new CreateNotificationFromEventUseCase({
      notificationRepository: {
        createFromEvent: vi.fn(async (notification) => {
          notifications.push(notification);
          return true;
        }),
      },
    });

    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: BUYER_ID, email: 'buyer@example.com', user_metadata: {} } },
      error: null,
    });
    app = createApp({
      ratingRoutes: createRatingRouter({
        ratingRepository,
        productRepository,
        profileRepository,
        orderRepository,
        outboxRepository,
        createRatingUseCase,
        getProductRatingsUseCase: new GetProductRatingsUseCase({
          ratingRepository,
          productRepository,
        }),
        getSellerRatingsUseCase: new GetSellerRatingsUseCase({
          ratingRepository,
          profileRepository,
        }),
      }),
    });
    app.locals.ratingNotificationUseCase = notificationUseCase;
  });

  async function deliverPendingRatingNotification() {
    const [event] = await sequelize.query(
      `select id, routing_key, payload from public.outbox_events order by id`,
      { type: QueryTypes.SELECT }
    );
    return app.locals.ratingNotificationUseCase.execute({
      eventId: event.id,
      routingKey: event.routing_key,
      payload: event.payload,
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a product rating, recalculates its average, notifies the owner, and rejects duplicates', async () => {
    const response = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .set('X-Timezone', 'America/Bogota')
      .send({ order_id: PRODUCT_ORDER_ID, product_id: PRODUCT_ID, rating: 5 });

    expect(response.status).toBe(201);
    expect(response.body.data.created_at).toMatch(/-05:00$/);
    const [product] = await sequelize.query(
      'select average_rating, ratings_count from public.products where id = :productId',
      { replacements: { productId: PRODUCT_ID }, type: QueryTypes.SELECT }
    );
    expect(Number(product.average_rating)).toBe(5);
    expect(product.ratings_count).toBe(1);
    await deliverPendingRatingNotification();
    expect(notifications[0]).toMatchObject({
      profileId: SELLER_ID,
      type: 'rating_received',
      payload: { product_id: PRODUCT_ID, score: 5 },
    });

    const duplicate = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: PRODUCT_ORDER_ID, product_id: PRODUCT_ID, rating: 4 });
    expect(duplicate.status).toBe(409);
  });

  it('creates a seller rating, recalculates the seller average, notifies the seller, and rejects duplicates', async () => {
    const response = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: SELLER_ORDER_ID, seller_id: SELLER_ID, rating: 4 });

    expect(response.status).toBe(201);
    const [seller] = await sequelize.query(
      'select average_rating, ratings_count from public.profiles where id = :sellerId',
      { replacements: { sellerId: SELLER_ID }, type: QueryTypes.SELECT }
    );
    expect(Number(seller.average_rating)).toBe(4);
    expect(seller.ratings_count).toBe(1);
    await deliverPendingRatingNotification();
    expect(notifications[0]).toMatchObject({
      profileId: SELLER_ID,
      type: 'rating_received',
      payload: { product_id: null, score: 4 },
    });

    const duplicate = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: SELLER_ORDER_ID, seller_id: SELLER_ID, rating: 5 });
    expect(duplicate.status).toBe(409);
  });

  it.each(
    ['pending', 'confirmed', 'shipped', 'cancelled'].flatMap((status) => [
      { status, target: { product_id: PRODUCT_ID } },
      { status, target: { seller_id: SELLER_ID } },
    ])
  )('rejects a $target rating for a $status order', async ({ status, target }) => {
    const orderId = 'd3b2ef22-2f3e-4ab1-ee90-9ee2e0613d44';
    orders.set(orderId, {
      id: orderId,
      buyerId: BUYER_ID,
      status,
      items: [{ productId: PRODUCT_ID }],
    });

    const response = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: orderId, rating: 5, ...target });

    expect(response.status).toBe(403);
  });

  it('rejects a seller rating when the delivered order contains no product from that seller', async () => {
    orders.set(SELLER_ORDER_ID, {
      id: SELLER_ORDER_ID,
      buyerId: BUYER_ID,
      status: 'delivered',
      items: [{ productId: OTHER_PRODUCT_ID }],
    });
    const response = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: SELLER_ORDER_ID, seller_id: SELLER_ID, rating: 5 });
    expect(response.status).toBe(403);
  });

  it('restricts authenticated database inserts to accounts with only the buyer role', async () => {
    const insertAs = (profileId) =>
      sequelize.transaction(async (transaction) => {
        await sequelize.query('set local role authenticated', { transaction });
        await sequelize.query(`select set_config('request.jwt.claim.sub', :profileId, true)`, {
          replacements: { profileId },
          transaction,
        });
        await sequelize.query(
          `insert into public.ratings (buyer_id, order_id, product_id, rating)
           values (:profileId, :orderId, :productId, 5)`,
          {
            replacements: {
              profileId,
              orderId: PRODUCT_ORDER_ID,
              productId: PRODUCT_ID,
            },
            transaction,
          }
        );
      });

    await expect(insertAs(BUYER_ID)).resolves.toBeUndefined();
    await expect(insertAs(SELLER_ID)).rejects.toMatchObject({
      original: { code: '42501' },
    });

    await sequelize.query(
      'insert into public.user_roles (profile_id, role_id) values (:buyerId, 3)',
      { replacements: { buyerId: BUYER_ID } }
    );
    await expect(insertAs(BUYER_ID)).rejects.toMatchObject({
      original: { code: '42501' },
    });
  });

  it.each([
    ['seller', { seller_id: BUYER_ID }],
    ['seller', { seller_id: SELLER_ID }],
    ['seller', { product_id: PRODUCT_ID }],
    ['admin', { seller_id: SELLER_ID }],
    ['admin', { product_id: PRODUCT_ID }],
  ])('returns 403 for %s role rating target %j', async (role, target) => {
    roles.set(BUYER_ID, [role]);
    const response = await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: PRODUCT_ORDER_ID, rating: 5, ...target });
    expect(response.status).toBe(403);
  });

  it('lists product and seller ratings with timezone-formatted timestamps', async () => {
    await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: PRODUCT_ORDER_ID, product_id: PRODUCT_ID, rating: 5 });
    await request(app)
      .post('/v1/ratings')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ order_id: SELLER_ORDER_ID, seller_id: SELLER_ID, rating: 4 });

    const productResponse = await request(app)
      .get(`/v1/products/${PRODUCT_ID}/ratings`)
      .set('X-Timezone', 'America/Bogota');
    const sellerResponse = await request(app)
      .get(`/v1/sellers/${SELLER_ID}/ratings`)
      .set('X-Timezone', 'America/Bogota');

    expect(productResponse.status).toBe(200);
    expect(productResponse.body.data[0].created_at).toMatch(/-05:00$/);
    expect(sellerResponse.status).toBe(200);
    expect(sellerResponse.body.data[0].created_at).toMatch(/-05:00$/);
  });
});
