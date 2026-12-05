import { ROLES } from '../constants/roles.js';

function assertBuyerRole(roles) {
  if (roles.length === 1 && roles[0] === ROLES.BUYER) return;
  const error = new Error('Only buyers may submit ratings');
  error.statusCode = 403;
  error.code = 'FORBIDDEN';
  throw error;
}

function isProductInOrder(order, productId) {
  return (order.items || []).some((item) => item.productId === productId);
}

async function orderContainsSellerProduct(items, sellerId, productRepository) {
  for (const item of items || []) {
    if (!item.productId) continue;
    const product = await productRepository.findById(item.productId);
    if (product?.seller_id === sellerId) return true;
  }
  return false;
}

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
    assertBuyerRole(roles);

    const order = await this.orderRepository.findById(orderId);
    if (!order || order.buyerId !== buyerId || order.status !== 'delivered') {
      return false;
    }

    if (productId) {
      return isProductInOrder(order, productId);
    }

    if (sellerId) {
      return orderContainsSellerProduct(order.items, sellerId, this.productRepository);
    }

    return false;
  }
}
