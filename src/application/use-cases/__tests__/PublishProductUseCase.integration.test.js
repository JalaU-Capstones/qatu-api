import { QueryTypes } from 'sequelize';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedTestDatabase } from '../../../infrastructure/persistence/__tests__/helpers/migratedTestDatabase.js';
import { ProductRepository } from '../../../infrastructure/persistence/repositories/ProductRepository.js';
import { PublishProductUseCase } from '../PublishProductUseCase.js';
import { UnpublishProductUseCase } from '../UnpublishProductUseCase.js';

const SELLER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OTHER_SELLER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CATEGORY_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCT_DRAFT = '10000000-0000-4000-8000-000000000001';
const PRODUCT_PUBLISHED = '10000000-0000-4000-8000-000000000002';
const PRODUCT_OTHER_SELLER = '10000000-0000-4000-8000-000000000003';

describe('PublishProductUseCase (integration, real PostgreSQL)', { timeout: 30_000 }, () => {
  let database;
  let sequelize;

  const runQuery = (sql, replacements = {}) =>
    sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

  const buildUseCase = () =>
    new PublishProductUseCase({
      productRepository: new ProductRepository({ db: sequelize }),
    });

  const insertProduct = async ({ id, sellerId, name, slug, state }) => {
    await sequelize.query(
      `insert into public.products (
         id, seller_id, category_id, name, slug, description, price,
         currency, stock, attributes, state
       ) values (
         :id, :sellerId, :categoryId, :name, :slug, :description, :price,
         :currency, :stock, :attributes::jsonb, :state
       )`,
      {
        replacements: {
          id,
          sellerId,
          categoryId: CATEGORY_ID,
          name,
          slug,
          description: 'Integration test product',
          price: 19.99,
          currency: 'USD',
          stock: 0,
          attributes: JSON.stringify({}),
          state,
        },
      }
    );
  };

  const getProductRow = async (productId) => {
    const [row] = await runQuery(
      `select id, state, seller_id, published_at, updated_at
       from public.products where id = :productId`,
      { productId }
    );
    return row;
  };

  beforeAll(async () => {
    database = await createMigratedTestDatabase('publish_product');
    ({ sequelize } = database);
  }, 120_000);

  afterAll(async () => {
    await database?.close();
  }, 120_000);

  beforeEach(async () => {
    await sequelize.query('delete from public.products;');
    await sequelize.query('delete from public.user_roles;');
    await sequelize.query('delete from public.profiles;');
    await sequelize.query('delete from public.categories;');
    await sequelize.query('delete from auth.users;');

    await sequelize.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values
         (:sellerId, 'seller@example.com', :sellerMetadata::jsonb),
         (:otherSellerId, 'other-seller@example.com', :otherSellerMetadata::jsonb)`,
      {
        replacements: {
          sellerId: SELLER,
          otherSellerId: OTHER_SELLER,
          sellerMetadata: JSON.stringify({ username: 'publish_seller' }),
          otherSellerMetadata: JSON.stringify({ username: 'publish_other_seller' }),
        },
      }
    );

    await sequelize.query(
      `insert into public.user_roles (profile_id, role_id)
       select p.id, r.id from public.profiles p, public.roles r
       where r.name = 'seller' and p.id in (:sellerId, :otherSellerId)
       on conflict do nothing`,
      { replacements: { sellerId: SELLER, otherSellerId: OTHER_SELLER } }
    );

    await sequelize.query(
      `insert into public.categories (id, name, slug)
       values (:id, 'Electronics', 'electronics')`,
      { replacements: { id: CATEGORY_ID } }
    );

    await insertProduct({
      id: PRODUCT_DRAFT,
      sellerId: SELLER,
      name: 'Draft Product',
      slug: 'draft-product',
      state: 'draft',
    });
    await insertProduct({
      id: PRODUCT_PUBLISHED,
      sellerId: SELLER,
      name: 'Published Product',
      slug: 'published-product',
      state: 'published',
    });
    await insertProduct({
      id: PRODUCT_OTHER_SELLER,
      sellerId: OTHER_SELLER,
      name: 'Other Seller Draft',
      slug: 'other-seller-draft',
      state: 'draft',
    });
  });

  it('publishes a draft, sets the trigger timestamp, and updates the row', async () => {
    const repo = new ProductRepository({ db: sequelize });
    const imagePath = `product-images/${PRODUCT_DRAFT}/cover.webp`;
    const imagePath2 = `product-images/${PRODUCT_DRAFT}/detail.webp`;
    await repo.addImage({ productId: PRODUCT_DRAFT, path: imagePath, altText: null, position: 0 });
    await repo.addImage({
      productId: PRODUCT_DRAFT,
      path: imagePath2,
      altText: 'Detail image',
      position: 1,
    });
    await repo.setPrimaryImageIfNull({ productId: PRODUCT_DRAFT, path: imagePath });

    const before = await getProductRow(PRODUCT_DRAFT);
    const startTime = Date.now();

    const result = await buildUseCase().execute({ productId: PRODUCT_DRAFT, sellerId: SELLER });

    const row = await getProductRow(PRODUCT_DRAFT);
    expect(result.data.state).toBe('published');
    expect(result.data.published_at).not.toBeNull();
    expect(result.data.seller.id).toBe(SELLER);
    expect(result.data.category.id).toBe(CATEGORY_ID);
    expect(result.data.images.length).toBeGreaterThanOrEqual(2);
    expect(result.data.primary_image_path).toContain(`product-images/${PRODUCT_DRAFT}`);
    expect(result.meta.timestamp).toEqual(expect.any(String));
    expect(row.state).toBe('published');
    expect(row.published_at).not.toBeNull();
    expect(new Date(row.updated_at).getTime()).toBeGreaterThan(
      new Date(before.updated_at).getTime()
    );
    expect(Math.abs(new Date(row.published_at).getTime() - startTime)).toBeLessThan(5_000);
  });

  it('rejects a draft without an image before publish', async () => {
    await expect(
      buildUseCase().execute({ productId: PRODUCT_DRAFT, sellerId: SELLER })
    ).rejects.toMatchObject({
      code: 'IMAGE_REQUIRED',
      statusCode: 422,
      message: 'A product must have at least one image before being published',
    });

    expect(await getProductRow(PRODUCT_DRAFT)).toMatchObject({ state: 'draft' });
  });

  it('returns PRODUCT_NOT_FOUND for an unknown product', async () => {
    await expect(
      buildUseCase().execute({
        productId: '10000000-0000-4000-8000-000000000099',
        sellerId: SELLER,
      })
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND', statusCode: 404 });
  });

  it('returns FORBIDDEN and leaves another seller product unchanged', async () => {
    await expect(
      buildUseCase().execute({ productId: PRODUCT_OTHER_SELLER, sellerId: SELLER })
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(await getProductRow(PRODUCT_OTHER_SELLER)).toMatchObject({ state: 'draft' });
  });

  it('returns INVALID_STATE_TRANSITION for an already published product', async () => {
    await expect(
      buildUseCase().execute({ productId: PRODUCT_PUBLISHED, sellerId: SELLER })
    ).rejects.toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      statusCode: 409,
      message: expect.stringContaining('published'),
    });

    expect(await getProductRow(PRODUCT_PUBLISHED)).toMatchObject({ state: 'published' });
  });

  it('rejects an invalid UUID without changing the database', async () => {
    await expect(
      buildUseCase().execute({ productId: 'not-a-uuid', sellerId: SELLER })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    expect((await getProductRow(PRODUCT_DRAFT)).state).toBe('draft');
  });

  it('allows only one concurrent publish to succeed', async () => {
    const repo = new ProductRepository({ db: sequelize });
    const imagePath = `product-images/${PRODUCT_DRAFT}/cover.webp`;
    await repo.addImage({ productId: PRODUCT_DRAFT, path: imagePath, altText: null, position: 0 });
    await repo.setPrimaryImageIfNull({ productId: PRODUCT_DRAFT, path: imagePath });

    const useCase = buildUseCase();
    const results = await Promise.allSettled([
      useCase.execute({ productId: PRODUCT_DRAFT, sellerId: SELLER }),
      useCase.execute({ productId: PRODUCT_DRAFT, sellerId: SELLER }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected.reason).toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      statusCode: 409,
    });
    expect(await getProductRow(PRODUCT_DRAFT)).toMatchObject({
      state: 'published',
    });
    expect((await getProductRow(PRODUCT_DRAFT)).published_at).not.toBeNull();
  });

  it('makes a published draft visible in the public listing', async () => {
    const repository = new ProductRepository({ db: sequelize });
    const imagePath = `product-images/${PRODUCT_DRAFT}/cover.webp`;
    await repository.addImage({
      productId: PRODUCT_DRAFT,
      path: imagePath,
      altText: null,
      position: 0,
    });
    await repository.setPrimaryImageIfNull({ productId: PRODUCT_DRAFT, path: imagePath });

    const before = await repository.findAll({});

    expect(before.items.map((item) => item.id)).toEqual([PRODUCT_PUBLISHED]);

    await buildUseCase().execute({ productId: PRODUCT_DRAFT, sellerId: SELLER });

    const after = repository.findAll({});
    expect((await after).items.map((item) => item.id)).toContain(PRODUCT_DRAFT);
    expect((await after).items).toHaveLength(2);
  });

  it('re-publishes an unpublished product and preserves original published_at timestamp', async () => {
    const repo = new ProductRepository({ db: sequelize });
    const imagePath = `product-images/${PRODUCT_PUBLISHED}/cover.webp`;
    await repo.addImage({
      productId: PRODUCT_PUBLISHED,
      path: imagePath,
      altText: null,
      position: 0,
    });
    await repo.setPrimaryImageIfNull({ productId: PRODUCT_PUBLISHED, path: imagePath });

    await sequelize.query(
      "update public.products set published_at = now() - interval '2 days' where id = :id",
      { replacements: { id: PRODUCT_PUBLISHED } }
    );

    const originalRow = await getProductRow(PRODUCT_PUBLISHED);
    const originalPublishedAt = originalRow.published_at;

    const unpublishUseCase = new UnpublishProductUseCase({ productRepository: repo });
    const unpublishRes = await unpublishUseCase.execute({
      productId: PRODUCT_PUBLISHED,
      sellerId: SELLER,
    });
    expect(unpublishRes.data.state).toBe('unpublished');

    const unpublishedRow = await getProductRow(PRODUCT_PUBLISHED);
    expect(unpublishedRow.state).toBe('unpublished');
    expect(new Date(unpublishedRow.published_at).getTime()).toBe(
      new Date(originalPublishedAt).getTime()
    );

    const publishRes = await buildUseCase().execute({
      productId: PRODUCT_PUBLISHED,
      sellerId: SELLER,
    });
    expect(publishRes.data.state).toBe('published');

    const republishedRow = await getProductRow(PRODUCT_PUBLISHED);
    expect(republishedRow.state).toBe('published');
    expect(new Date(republishedRow.published_at).getTime()).toBe(
      new Date(originalPublishedAt).getTime()
    );
  });
});
