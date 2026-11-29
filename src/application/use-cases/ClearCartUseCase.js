import { assertNotAdmin } from '../utils/assertNotAdmin.js';

export class ClearCartUseCase {
  constructor({ cartRepository, profileRepository } = {}) {
    if (!cartRepository) throw new Error('cartRepository is required');
    this.cartRepository = cartRepository;
    this.profileRepository = profileRepository;
  }

  async execute({ userId }) {
    await assertNotAdmin(
      this.profileRepository,
      userId,
      'Administrators cannot perform cart operations'
    );
    await this.cartRepository.clearCart(userId);
  }
}
