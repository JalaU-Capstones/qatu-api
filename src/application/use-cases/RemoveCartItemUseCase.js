import { assertNotAdmin } from '../utils/assertNotAdmin.js';

export class RemoveCartItemUseCase {
  constructor({ cartRepository, profileRepository } = {}) {
    this.cartRepository = cartRepository;
    this.profileRepository = profileRepository;
  }

  /**
   * Executes the remove cart item use case.
   *
   * @param {Object} params
   * @param {string} params.userId - The ID of the authenticated user.
   * @param {string} params.cartItemId - The ID of the cart item to remove.
   */
  async execute({ userId, cartItemId }) {
    await assertNotAdmin(
      this.profileRepository,
      userId,
      'Administrators cannot perform cart operations'
    );

    const cartItem = await this.cartRepository.findById(cartItemId);

    if (!cartItem || cartItem.userId !== userId) {
      const err = new Error('Cart item not found');
      err.code = 'NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    await this.cartRepository.removeItem(cartItemId);
  }
}
