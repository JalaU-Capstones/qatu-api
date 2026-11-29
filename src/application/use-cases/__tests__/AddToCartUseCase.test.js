import { describe, it, expect, vi } from 'vitest';
import { CartItem } from '../../../domain/entities/CartItem.js';
import { Product } from '../../../domain/entities/Product.js';
import { CannotBuyOwnProductError } from '../../../domain/errors/CheckoutErrors.js';
import { AddToCartRequestDTO } from '../../dtos/AddToCartDTO.js';
import { AddToCartUseCase } from '../AddToCartUseCase.js';

describe('AddToCartUseCase', () => {
  const userId = '00000000-0000-4000-8000-000000000001';
  const productId = '10000000-0000-4000-8000-000000000001';

  it('should throw an error when dependencies are missing', () => {
    expect(() => new AddToCartUseCase()).toThrow('cartRepository is required');
    expect(() => new AddToCartUseCase({ cartRepository: {} })).toThrow(
      'productRepository is required'
    );
  });

  it('Scenario 1: Happy path (product published, stock 10, no existing cart item)', async () => {
    const product = new Product({
      id: productId,
      name: 'Test Product',
      slug: 'test-product',
      price: 10,
      stock: 10,
      state: 'published',
    });

    const expectedCartItem = new CartItem({
      id: 'c-1',
      userId,
      productId,
      quantity: 1,
      createdAt: new Date('2026-10-23T00:00:00Z'),
      updatedAt: new Date('2026-10-23T00:00:00Z'),
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(null),
      incrementQuantity: vi.fn().mockResolvedValue(expectedCartItem),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    const result = await useCase.execute(requestDto);

    expect(productRepository.findById).toHaveBeenCalledWith(productId);
    expect(cartRepository.findByUserAndProduct).toHaveBeenCalledWith({ userId, productId });
    expect(cartRepository.incrementQuantity).toHaveBeenCalledWith({
      userId,
      productId,
      delta: 1,
    });
    expect(cartRepository.countByUser).not.toHaveBeenCalled();

    const json = result.toJSON();
    expect(json).toEqual({
      id: 'c-1',
      user_id: userId,
      product_id: productId,
      quantity: 1,
      created_at: '2026-10-23T00:00:00.000Z',
      updated_at: '2026-10-23T00:00:00.000Z',
    });
  });

  it('Scenario 2: Incrementing existing item (existing quantity 2, stock 10, delta 1 -> quantity 3)', async () => {
    const product = new Product({
      id: productId,
      name: 'Test Product',
      slug: 'test-product',
      price: 10,
      stock: 10,
      state: 'published',
    });

    const existingCartItem = new CartItem({
      id: 'c-1',
      userId,
      productId,
      quantity: 2,
    });

    const updatedCartItem = new CartItem({
      id: 'c-1',
      userId,
      productId,
      quantity: 3,
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(existingCartItem),
      incrementQuantity: vi.fn().mockResolvedValue(updatedCartItem),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    const result = await useCase.execute(requestDto);

    expect(cartRepository.incrementQuantity).toHaveBeenCalledWith({
      userId,
      productId,
      delta: 1,
    });
    expect(cartRepository.countByUser).not.toHaveBeenCalled();
    expect(result.toJSON().quantity).toBe(3);
  });

  it('Scenario 3: Product not found (findById returns null) -> throws PRODUCT_NOT_FOUND (404)', async () => {
    const cartRepository = {
      findByUserAndProduct: vi.fn(),
      incrementQuantity: vi.fn(),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(null),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    await expect(useCase.execute(requestDto)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
      statusCode: 404,
      message: 'Product not found',
    });

    expect(cartRepository.findByUserAndProduct).not.toHaveBeenCalled();
    expect(cartRepository.incrementQuantity).not.toHaveBeenCalled();
    expect(cartRepository.countByUser).not.toHaveBeenCalled();
  });

  it('Scenario 4: Product not published (state: draft, stock 10) -> throws PRODUCT_NOT_AVAILABLE (422)', async () => {
    const product = new Product({
      id: productId,
      name: 'Draft Product',
      slug: 'draft-product',
      price: 10,
      stock: 10,
      state: 'draft',
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn(),
      incrementQuantity: vi.fn(),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    await expect(useCase.execute(requestDto)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_AVAILABLE',
      statusCode: 422,
      message: 'Product is not available for purchase',
    });

    expect(cartRepository.findByUserAndProduct).not.toHaveBeenCalled();
    expect(cartRepository.incrementQuantity).not.toHaveBeenCalled();
    expect(cartRepository.countByUser).not.toHaveBeenCalled();
  });

  it('Scenario 5: Product out of stock (state: published, stock 0) -> throws PRODUCT_OUT_OF_STOCK (422)', async () => {
    const product = new Product({
      id: productId,
      name: 'Out of Stock Product',
      slug: 'oos-product',
      price: 10,
      stock: 0,
      state: 'published',
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(null),
      incrementQuantity: vi.fn(),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    await expect(useCase.execute(requestDto)).rejects.toMatchObject({
      code: 'PRODUCT_OUT_OF_STOCK',
      statusCode: 422,
      message: 'Product out of stock',
    });

    expect(cartRepository.incrementQuantity).not.toHaveBeenCalled();
    expect(cartRepository.countByUser).not.toHaveBeenCalled();
  });

  it('Scenario 6: Insufficient stock (stock 5, existing quantity 4, delta 2) -> throws INSUFFICIENT_STOCK (422)', async () => {
    const product = new Product({
      id: productId,
      name: 'Low Stock Product',
      slug: 'low-stock-product',
      price: 10,
      stock: 5,
      state: 'published',
    });

    const existingCartItem = new CartItem({
      id: 'c-1',
      userId,
      productId,
      quantity: 4,
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(existingCartItem),
      incrementQuantity: vi.fn(),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 2 });

    const promise = useCase.execute(requestDto);

    await expect(promise).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      statusCode: 422,
    });

    try {
      await promise;
    } catch (err) {
      expect(err.message).toContain('4');
      expect(err.message).toContain('1 more available');
    }

    expect(cartRepository.incrementQuantity).not.toHaveBeenCalled();
    expect(cartRepository.countByUser).not.toHaveBeenCalled();
  });

  it('reports an out-of-stock cart when no units remain', async () => {
    const product = new Product({
      id: productId,
      name: 'Sold Out Product',
      slug: 'sold-out-product',
      price: 10,
      stock: 2,
      state: 'published',
    });
    const cartRepository = {
      findByUserAndProduct: vi
        .fn()
        .mockResolvedValue(new CartItem({ id: 'c-2', userId, productId, quantity: 2 })),
      incrementQuantity: vi.fn(),
      countByUser: vi.fn(),
    };
    const productRepository = { findById: vi.fn().mockResolvedValue(product) };
    const useCase = new AddToCartUseCase({ cartRepository, productRepository });

    await expect(
      useCase.execute(new AddToCartRequestDTO({ userId, productId, quantity: 1 }))
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', statusCode: 422 });

    expect(cartRepository.incrementQuantity).not.toHaveBeenCalled();
  });

  it('Guards against regression: never calls cartRepository.countByUser and never accesses productRepository.db', async () => {
    const product = new Product({
      id: productId,
      name: 'Test Product',
      slug: 'test-product',
      price: 10,
      stock: 10,
      state: 'published',
    });

    const cartItem = new CartItem({
      id: 'c-1',
      userId,
      productId,
      quantity: 1,
    });

    const countByUserMock = vi.fn();
    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(null),
      incrementQuantity: vi.fn().mockResolvedValue(cartItem),
      countByUser: countByUserMock,
    };

    const dbQueryMock = vi.fn();
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
      db: {
        query: dbQueryMock,
      },
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    await useCase.execute(new AddToCartRequestDTO({ userId, productId, quantity: 1 }));

    expect(countByUserMock).not.toHaveBeenCalled();
    expect(dbQueryMock).not.toHaveBeenCalled();
  });

  it('Scenario 7: Rejects when product.seller_id === userId -> throws CannotBuyOwnProductError (422)', async () => {
    const product = new Product({
      id: productId,
      seller_id: userId,
      name: 'My Own Product',
      slug: 'my-own-product',
      price: 10,
      stock: 10,
      state: 'published',
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(null),
      incrementQuantity: vi.fn(),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    const promise = useCase.execute(requestDto);

    await expect(promise).rejects.toBeInstanceOf(CannotBuyOwnProductError);
    await expect(promise).rejects.toMatchObject({
      code: 'CANNOT_BUY_OWN_PRODUCT',
      statusCode: 422,
    });
    await expect(promise).rejects.toThrow('You cannot purchase your own product: My Own Product');

    expect(cartRepository.incrementQuantity).not.toHaveBeenCalled();
  });

  it('Scenario 8: Allows when product.seller_id !== userId -> succeeds', async () => {
    const otherSellerId = '99999999-9999-4999-8999-999999999999';
    const product = new Product({
      id: productId,
      seller_id: otherSellerId,
      name: 'Other Seller Product',
      slug: 'other-seller-product',
      price: 10,
      stock: 10,
      state: 'published',
    });

    const cartItem = new CartItem({
      id: 'c-1',
      userId,
      productId,
      quantity: 1,
    });

    const cartRepository = {
      findByUserAndProduct: vi.fn().mockResolvedValue(null),
      incrementQuantity: vi.fn().mockResolvedValue(cartItem),
      countByUser: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn().mockResolvedValue(product),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    const result = await useCase.execute(requestDto);

    expect(cartRepository.incrementQuantity).toHaveBeenCalledWith({
      userId,
      productId,
      delta: 1,
    });
    expect(result.toJSON().product_id).toBe(productId);
  });

  it('Scenario 9: Rejects administrator users with 403 FORBIDDEN', async () => {
    const cartRepository = {
      findByUserAndProduct: vi.fn(),
      incrementQuantity: vi.fn(),
    };
    const productRepository = {
      findById: vi.fn(),
    };
    const profileRepository = {
      getRoleNames: vi.fn().mockResolvedValue(['admin']),
    };

    const useCase = new AddToCartUseCase({ cartRepository, productRepository, profileRepository });
    const requestDto = new AddToCartRequestDTO({ userId, productId, quantity: 1 });

    await expect(useCase.execute(requestDto)).rejects.toMatchObject({
      message: 'Administrators cannot perform cart operations',
      code: 'FORBIDDEN',
      statusCode: 403,
    });
    expect(productRepository.findById).not.toHaveBeenCalled();
    expect(cartRepository.findByUserAndProduct).not.toHaveBeenCalled();
  });
});
