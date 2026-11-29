import { CannotBuyOwnProductError } from '../../domain/errors/CheckoutErrors.js';
// eslint-disable-next-line no-unused-vars
import { AddToCartRequestDTO, AddToCartResponseDTO } from '../dtos/AddToCartDTO.js';
import { assertNotAdmin } from '../utils/assertNotAdmin.js';

export class AddToCartUseCase {
  /**
   * @param {Object} dependencies
   * @param {import('../../domain/repositories/ICartRepository.js').ICartRepository} dependencies.cartRepository
   * @param {import('../../domain/repositories/IProductRepository.js').IProductRepository} dependencies.productRepository
   * @param {import('../../domain/repositories/IProfileRepository.js').IProfileRepository} [dependencies.profileRepository]
   */
  constructor({ cartRepository, productRepository, profileRepository } = {}) {
    if (!cartRepository) {
      throw new Error('cartRepository is required');
    }
    if (!productRepository) {
      throw new Error('productRepository is required');
    }
    this.cartRepository = cartRepository;
    this.productRepository = productRepository;
    this.profileRepository = profileRepository;
  }

  /**
   * Orchestrates the business rules for adding an item to a user's shopping cart.
   *
   * @param {AddToCartRequestDTO} requestDto
   * @returns {Promise<AddToCartResponseDTO>}
   */
  async execute(requestDto) {
    const { userId, productId, quantity: delta } = requestDto;

    await assertNotAdmin(
      this.profileRepository,
      userId,
      'Administrators cannot perform cart operations'
    );

    const product = await this.productRepository.findById(productId);

    if (!product) {
      const err = new Error('Product not found');
      err.code = 'PRODUCT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    if (product.state !== 'published') {
      const err = new Error('Product is not available for purchase');
      err.code = 'PRODUCT_NOT_AVAILABLE';
      err.statusCode = 422;
      throw err;
    }

    const existing = await this.cartRepository.findByUserAndProduct({ userId, productId });
    const currentQuantity = existing ? existing.quantity : 0;

    if (product.stock === 0) {
      const err = new Error('Product out of stock');
      err.code = 'PRODUCT_OUT_OF_STOCK';
      err.statusCode = 422;
      throw err;
    } else if (currentQuantity + delta > product.stock) {
      const remaining = product.stock - currentQuantity;
      const err = new Error(
        remaining > 0
          ? `Insufficient stock. You already have ${currentQuantity} in your cart; only ${remaining} more available.`
          : 'Product out of stock'
      );
      err.code = 'INSUFFICIENT_STOCK';
      err.statusCode = 422;
      throw err;
    }

    if ((product.seller_id ?? product.sellerId) === userId) {
      throw new CannotBuyOwnProductError(product.name);
    }

    const updatedItem = await this.cartRepository.incrementQuantity({ userId, productId, delta });

    return new AddToCartResponseDTO({ item: updatedItem });
  }
}
