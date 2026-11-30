import { ROLES } from '../constants/roles.js';

export class RatingEligibilityService {
  constructor({ orderRepository, productRepository, profileRepository }) {
    if (!orderRepository) throw new Error('orderRepository is required');
    if (!productRepository) throw new Error('productRepository is required');
    if (!profileRepository) throw new Error('profileRepository is required');
    this.orderRepository = orderRepository;
    this.productRepository = productRepository;
    this.profileRepository = profileRepository;
  }

  async verify({ buyerId, orderId, productId = null, sellerId = null }) {
    const roles = await this.profileRepository.getRoleNames(buyerId);
    if (roles.length !== 1 || roles[0] !== ROLES.BUYER) {
      const error = new Error('Only buyers may submit ratings');
      error.statusCode = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    const order = await this.orderRepository.findById(orderId);
    if (!order || order.buyerId !== buyerId || order.status !== 'delivered') {
      return false;
    }

    if (productId) {
      return (order.items || []).some((item) => item.productId === productId);
    }

    if (sellerId) {
      for (const item of order.items || []) {
        if (!item.productId) continue;
        const product = await this.productRepository.findById(item.productId);
        if (product?.seller_id === sellerId) return true;
      }
    }

    return false;
  }
}
