export class Rating {
  constructor({
    id = null,
    buyerId,
    buyer_id,
    orderId,
    order_id,
    productId = null,
    product_id = null,
    sellerId = null,
    seller_id = null,
    rating,
    score,
    title = null,
    comment = null,
    createdAt = null,
    created_at = null,
    updatedAt = null,
    updated_at = null,
  } = {}) {
    const resolvedBuyerId = buyerId ?? buyer_id;
    const resolvedOrderId = orderId ?? order_id;
    const resolvedProductId = productId ?? product_id;
    const resolvedSellerId = sellerId ?? seller_id;
    const resolvedRating = rating ?? score;

    if (!resolvedBuyerId) throw new TypeError('Rating buyerId is required');
    if (!resolvedOrderId) throw new TypeError('Rating orderId is required');
    if (!resolvedProductId && !resolvedSellerId) {
      throw new TypeError('Rating target is required');
    }
    if (
      !Number.isInteger(Number(resolvedRating)) ||
      Number(resolvedRating) < 1 ||
      Number(resolvedRating) > 5
    ) {
      throw new RangeError('Rating must be between 1 and 5');
    }

    this.id = id ?? null;
    this.buyerId = resolvedBuyerId;
    this.orderId = resolvedOrderId;
    this.productId = resolvedProductId || null;
    this.sellerId = resolvedSellerId || null;
    this.rating = Number(resolvedRating);
    this.title = title ? String(title).trim() : null;
    this.comment = comment ? String(comment).trim() : null;
    const rawCreatedAt = createdAt ?? created_at;
    const rawUpdatedAt = updatedAt ?? updated_at;
    this.createdAt = rawCreatedAt ? new Date(rawCreatedAt) : null;
    this.updatedAt = rawUpdatedAt ? new Date(rawUpdatedAt) : null;
  }

  toJSON() {
    return {
      id: this.id,
      buyer_id: this.buyerId,
      order_id: this.orderId,
      product_id: this.productId,
      seller_id: this.sellerId,
      rating: this.rating,
      title: this.title,
      comment: this.comment,
      created_at: this.createdAt ? this.createdAt.toISOString() : null,
      updated_at: this.updatedAt ? this.updatedAt.toISOString() : null,
    };
  }
}
