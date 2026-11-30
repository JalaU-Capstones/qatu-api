export class RatingEligibilityService {
  constructor({ orderRepository, productRepository }) {
    if (!orderRepository) throw new Error('orderRepository is required');
    if (!productRepository) throw new Error('productRepository is required');
    this.orderRepository = orderRepository;
    this.productRepository = productRepository;
  }

  async verify({ buyerId, orderId, productId = null, sellerId = null }) {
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
