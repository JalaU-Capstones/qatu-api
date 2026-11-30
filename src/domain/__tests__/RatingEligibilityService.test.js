import { describe, expect, it, vi } from 'vitest';
import { RatingEligibilityService } from '../services/RatingEligibilityService.js';

const buyerId = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const orderId = '9d1e2f3a-4b5c-6d7e-8f9a-0b1c2d3e4f5a';
const productId = '7e2b9a6c-1f2d-4b6e-8c3a-9d5f1e2a4b7c';
const sellerId = 'b1f0cd00-0d1c-4ef9-cc7e-7cc0ce491b22';

describe('RatingEligibilityService', () => {
  it('allows a product rating for a delivered order containing the product', async () => {
    const orderRepository = {
      findById: vi.fn().mockResolvedValue({
        buyerId,
        status: 'delivered',
        items: [{ productId }],
      }),
    };
    const service = new RatingEligibilityService({
      orderRepository,
      productRepository: { findById: vi.fn() },
      profileRepository: { getRoleNames: vi.fn().mockResolvedValue(['buyer']) },
    });

    await expect(service.verify({ buyerId, orderId, productId })).resolves.toBe(true);
  });

  it('allows a seller rating when a delivered order contains that seller product', async () => {
    const orderRepository = {
      findById: vi.fn().mockResolvedValue({
        buyerId,
        status: 'delivered',
        items: [{ productId }],
      }),
    };
    const productRepository = { findById: vi.fn().mockResolvedValue({ seller_id: sellerId }) };
    const service = new RatingEligibilityService({
      orderRepository,
      productRepository,
      profileRepository: { getRoleNames: vi.fn().mockResolvedValue(['buyer']) },
    });

    await expect(service.verify({ buyerId, orderId, sellerId })).resolves.toBe(true);
  });

  it.each(['pending', 'confirmed', 'shipped', 'cancelled'])(
    'rejects an order with status %s',
    async (status) => {
      const service = new RatingEligibilityService({
        orderRepository: {
          findById: vi.fn().mockResolvedValue({ buyerId, status, items: [{ productId }] }),
        },
        productRepository: { findById: vi.fn() },
        profileRepository: { getRoleNames: vi.fn().mockResolvedValue(['buyer']) },
      });
      await expect(service.verify({ buyerId, orderId, productId })).resolves.toBe(false);
    }
  );

  it('rejects another buyer and a delivered order that does not contain the target', async () => {
    const orderRepository = {
      findById: vi
        .fn()
        .mockResolvedValueOnce({
          buyerId: 'c2a1de11-1e2d-4fa0-dd8f-8dd1df502c33',
          status: 'delivered',
          items: [{ productId }],
        })
        .mockResolvedValueOnce({
          buyerId,
          status: 'delivered',
          items: [{ productId: 'd3b2ef22-2f3e-4ab1-ee90-9ee2e0613d44' }],
        }),
    };
    const service = new RatingEligibilityService({
      orderRepository,
      productRepository: { findById: vi.fn() },
      profileRepository: { getRoleNames: vi.fn().mockResolvedValue(['buyer']) },
    });

    await expect(service.verify({ buyerId, orderId, productId })).resolves.toBe(false);
    await expect(service.verify({ buyerId, orderId, productId })).resolves.toBe(false);
  });

  it.each([
    { roles: ['seller'] },
    { roles: ['admin'] },
    { roles: ['buyer', 'seller'] },
    { roles: ['buyer', 'admin'] },
  ])('rejects non-buyer-only role sets $roles before checking orders', async ({ roles }) => {
    const orderRepository = { findById: vi.fn() };
    const service = new RatingEligibilityService({
      orderRepository,
      productRepository: { findById: vi.fn() },
      profileRepository: { getRoleNames: vi.fn().mockResolvedValue(roles) },
    });

    await expect(service.verify({ buyerId, orderId, productId })).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
    expect(orderRepository.findById).not.toHaveBeenCalled();
  });
});
