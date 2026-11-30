import { describe, expect, it, vi } from 'vitest';
import { GetProductRatingsUseCase } from '../GetProductRatingsUseCase.js';
import { GetSellerRatingsUseCase } from '../GetSellerRatingsUseCase.js';

const productId = '7e2b9a6c-1f2d-4b6e-8c3a-9d5f1e2a4b7c';
const sellerId = 'b1f0cd00-0d1c-4ef9-cc7e-7cc0ce491b22';

describe('Rating list use cases', () => {
  it('lists product ratings and verifies the product exists', async () => {
    const ratingRepository = {
      listByProduct: vi.fn().mockResolvedValue({
        items: [{ toJSON: () => ({ id: 'rating-id', product_id: productId, rating: 5 }) }],
        total: 1,
        page: 1,
        limit: 20,
      }),
    };
    const useCase = new GetProductRatingsUseCase({
      ratingRepository,
      productRepository: { findById: vi.fn().mockResolvedValue({ id: productId }) },
    });
    const result = await useCase.execute({ productId, page: 1, limit: 20 });
    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
  });

  it('lists seller ratings and verifies the seller exists', async () => {
    const ratingRepository = {
      listBySeller: vi.fn().mockResolvedValue({
        items: [{ toJSON: () => ({ id: 'rating-id', seller_id: sellerId, rating: 4 }) }],
        total: 1,
        page: 1,
        limit: 20,
      }),
    };
    const useCase = new GetSellerRatingsUseCase({
      ratingRepository,
      profileRepository: { findById: vi.fn().mockResolvedValue({ id: sellerId }) },
    });
    const result = await useCase.execute({ sellerId, page: 1, limit: 20 });
    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
  });

  it('returns 404 for unknown product or seller', async () => {
    const productUseCase = new GetProductRatingsUseCase({
      ratingRepository: { listByProduct: vi.fn() },
      productRepository: { findById: vi.fn().mockResolvedValue(null) },
    });
    const sellerUseCase = new GetSellerRatingsUseCase({
      ratingRepository: { listBySeller: vi.fn() },
      profileRepository: { findById: vi.fn().mockResolvedValue(null) },
    });
    await expect(productUseCase.execute({ productId })).rejects.toMatchObject({ statusCode: 404 });
    await expect(sellerUseCase.execute({ sellerId })).rejects.toMatchObject({ statusCode: 404 });
  });
});
