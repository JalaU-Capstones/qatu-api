import { QueryTypes } from 'sequelize';
import { Rating } from '../../../domain/entities/Rating.js';
import { IRatingRepository } from '../../../domain/repositories/IRatingRepository.js';
import { sequelize } from '../../config/sequelize.js';

export class RatingRepository extends IRatingRepository {
  constructor({ db = sequelize } = {}) {
    super();
    this.db = db;
  }

  _map(row) {
    return new Rating({
      id: row.id,
      buyerId: row.buyer_id,
      orderId: row.order_id,
      productId: row.product_id,
      sellerId: row.seller_id,
      rating: row.rating,
      title: row.title,
      comment: row.comment,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  async findDuplicate({ buyerId, productId = null, sellerId = null }, { transaction } = {}) {
    const rows = await this.db.query(
      `SELECT id, buyer_id, order_id, product_id, seller_id, rating, title, comment, created_at, updated_at
       FROM public.ratings
       WHERE buyer_id = :buyerId
         AND (product_id = :productId OR seller_id = :sellerId)
       LIMIT 1`,
      {
        replacements: { buyerId, productId, sellerId },
        type: QueryTypes.SELECT,
        ...(transaction ? { transaction } : {}),
      }
    );
    return rows?.[0] ? this._map(rows[0]) : null;
  }

  async create(
    { buyerId, orderId, productId = null, sellerId = null, rating, title = null, comment = null },
    { transaction } = {}
  ) {
    const rows = await this.db.query(
      `INSERT INTO public.ratings
         (buyer_id, order_id, product_id, seller_id, rating, title, comment)
       VALUES
         (:buyerId, :orderId, :productId, :sellerId, :rating, :title, :comment)
       RETURNING id, buyer_id, order_id, product_id, seller_id, rating, title, comment, created_at, updated_at`,
      {
        replacements: { buyerId, orderId, productId, sellerId, rating, title, comment },
        type: QueryTypes.SELECT,
        ...(transaction ? { transaction } : {}),
      }
    );
    if (!rows?.[0]) throw new Error('Failed to create rating');
    return this._map(rows[0]);
  }

  async listByProduct(productId, { page = 1, limit = 20 } = {}) {
    return this._list({ column: 'product_id', targetId: productId, page, limit });
  }

  async listBySeller(sellerId, { page = 1, limit = 20 } = {}) {
    return this._list({ column: 'seller_id', targetId: sellerId, page, limit });
  }

  async _list({ column, targetId, page, limit }) {
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Math.min(100, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;
    const count = await this.db.query(
      `SELECT COUNT(*) AS total FROM public.ratings WHERE ${column} = :targetId`,
      { replacements: { targetId }, type: QueryTypes.SELECT }
    );
    const total = Number(count?.[0]?.total || 0);
    const rows = await this.db.query(
      `SELECT id, buyer_id, order_id, product_id, seller_id, rating, title, comment, created_at, updated_at
       FROM public.ratings
       WHERE ${column} = :targetId
       ORDER BY created_at DESC
       LIMIT :limit OFFSET :offset`,
      { replacements: { targetId, limit: limitNum, offset }, type: QueryTypes.SELECT }
    );
    return {
      items: (rows || []).map((row) => this._map(row)),
      total,
      page: pageNum,
      limit: limitNum,
    };
  }
}
