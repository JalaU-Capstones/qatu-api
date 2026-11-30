export class RatingDTO {
  constructor(rating) {
    const json = typeof rating?.toJSON === 'function' ? rating.toJSON() : rating;
    Object.assign(this, json);
  }

  toJSON() {
    return {
      id: this.id,
      buyer_id: this.buyer_id,
      order_id: this.order_id,
      product_id: this.product_id,
      seller_id: this.seller_id,
      rating: this.rating,
      title: this.title,
      comment: this.comment,
      created_at: this.created_at,
      updated_at: this.updated_at,
    };
  }
}
