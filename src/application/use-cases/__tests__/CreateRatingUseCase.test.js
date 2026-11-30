import { describe, expect, it, vi } from 'vitest';
import { CreateRatingUseCase } from '../CreateRatingUseCase.js';

const buyerId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const orderId = '9d1e2f3a-4b5c-6d7e-8f9a-0b1c2d3e4f5a';
const productId = '7e2b9a6c-1f2d-4b6e-8c3a-9d5f1e2a4b7c';
const sellerId = 'b1f0cd00-0d1c-4ef9-cc7e-7cc0ce491b22';

function makeDeps(overrides = {}) {
  const transaction = {};
  return {
    transactionManager: { run: vi.fn((work) => work(transaction)) },
    ratingRepository: {
      findDuplicate: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: 'c3e1ef33-3f4a-4c20-ff11-1ff3f1724e55',
        rating: 5,
        toJSON: () => ({
          id: 'c3e1ef33-3f4a-4c20-ff11-1ff3f1724e55',
          buyer_id: buyerId,
          order_id: orderId,
          product_id: productId,
          seller_id: null,
          rating: 5,
          comment: 'Great',
          created_at: '2026-11-29T18:35:12.365Z',
          updated_at: '2026-11-29T18:35:12.365Z',
        }),
      }),
    },
    productRepository: { findById: vi.fn().mockResolvedValue({ seller_id: sellerId }) },
    profileRepository: {
      findById: vi.fn().mockResolvedValue({ id: sellerId }),
      getRoleNames: vi
        .fn()
        .mockImplementation(async (id) => (id === sellerId ? ['seller'] : ['buyer'])),
    },
    outboxRepository: { enqueue: vi.fn().mockResolvedValue('event-id') },
    eligibilityService: { verify: vi.fn().mockResolvedValue(true) },
    recordAuditEventUseCase: { execute: vi.fn().mockResolvedValue({}) },
    ...overrides,
  };
}

describe('CreateRatingUseCase', () => {
  it('creates a product rating, outbox event, and audit event', async () => {
    const deps = makeDeps();
    const useCase = new CreateRatingUseCase(deps);
    const result = await useCase.execute({
      buyerId,
      orderId,
      productId,
      rating: 5,
      comment: 'Great',
    });

    expect(result.data.rating).toBe(5);
    expect(deps.ratingRepository.create).toHaveBeenCalled();
    expect(deps.outboxRepository.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'RatingReceived', routingKey: 'rating.received' }),
      expect.any(Object)
    );
    expect(deps.recordAuditEventUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'rating.created', entity_type: 'rating' }),
      expect.any(Object)
    );
  });

  it('creates a seller rating and notifies the seller', async () => {
    const deps = makeDeps();
    const useCase = new CreateRatingUseCase(deps);
    await useCase.execute({ buyerId, orderId, sellerId, rating: 4 });
    expect(deps.outboxRepository.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ seller_id: sellerId, product_id: null, score: 5 }),
      }),
      expect.any(Object)
    );
  });

  it('returns 403 without delivered eligibility', async () => {
    const deps = makeDeps({
      eligibilityService: { verify: vi.fn().mockResolvedValue(false) },
    });
    const useCase = new CreateRatingUseCase(deps);
    await expect(useCase.execute({ buyerId, orderId, productId, rating: 5 })).rejects.toMatchObject(
      { statusCode: 403 }
    );
  });

  it.each([
    { productId, sellerId: null },
    { productId: null, sellerId },
  ])('returns 409 when buyer has already rated target $productId/$sellerId', async (target) => {
    const deps = makeDeps({
      ratingRepository: {
        findDuplicate: vi.fn().mockResolvedValue({ id: 'existing-rating' }),
        create: vi.fn(),
      },
    });
    const useCase = new CreateRatingUseCase(deps);
    await expect(useCase.execute({ buyerId, orderId, rating: 5, ...target })).rejects.toMatchObject(
      { statusCode: 409, code: 'CONFLICT' }
    );
    expect(deps.ratingRepository.create).not.toHaveBeenCalled();
  });

  it.each([
    { roles: ['seller'] },
    { roles: ['admin'] },
    { roles: ['buyer', 'seller'] },
    { roles: ['buyer', 'admin'] },
  ])('rejects direct use-case calls for role set $roles', async ({ roles }) => {
    const deps = makeDeps({
      profileRepository: {
        findById: vi.fn(),
        getRoleNames: vi.fn().mockResolvedValue(roles),
      },
    });
    const useCase = new CreateRatingUseCase(deps);

    await expect(useCase.execute({ buyerId, orderId, productId, rating: 5 })).rejects.toMatchObject(
      { statusCode: 403, code: 'FORBIDDEN' }
    );
    expect(deps.eligibilityService.verify).not.toHaveBeenCalled();
    expect(deps.ratingRepository.create).not.toHaveBeenCalled();
  });

  it('maps a concurrent database duplicate to 409', async () => {
    const uniqueViolation = new Error('unique constraint');
    uniqueViolation.original = { code: '23505' };
    const deps = makeDeps({
      transactionManager: { run: vi.fn().mockRejectedValue(uniqueViolation) },
    });
    const useCase = new CreateRatingUseCase(deps);
    await expect(useCase.execute({ buyerId, orderId, sellerId, rating: 5 })).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });
});
