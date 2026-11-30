import {
  AUDIT_ACTIONS,
  AUDIT_EVENT_TYPES,
  AUDIT_OUTCOMES,
} from '../../domain/constants/auditLogEvents.js';
import { buildRatingReceivedEvent } from '../../domain/events/RatingReceived.js';

export class CreateRatingUseCase {
  constructor({
    transactionManager,
    ratingRepository,
    productRepository,
    profileRepository,
    outboxRepository,
    eligibilityService,
    recordAuditEventUseCase,
  } = {}) {
    for (const [name, dependency] of Object.entries({
      transactionManager,
      ratingRepository,
      productRepository,
      profileRepository,
      outboxRepository,
      eligibilityService,
    })) {
      if (!dependency) throw new Error(`${name} is required`);
    }
    this.transactionManager = transactionManager;
    this.ratingRepository = ratingRepository;
    this.productRepository = productRepository;
    this.profileRepository = profileRepository;
    this.outboxRepository = outboxRepository;
    this.eligibilityService = eligibilityService;
    this.recordAuditEventUseCase = recordAuditEventUseCase;
  }

  async execute({ buyerId, orderId, productId = null, sellerId = null, rating, title, comment }) {
    if (!productId && !sellerId) {
      const error = new Error('A product or seller target is required');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      throw error;
    }
    if (productId && sellerId) {
      const error = new Error('A rating may target a product or seller, but not both');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      throw error;
    }

    const eligible = await this.eligibilityService.verify({
      buyerId,
      orderId,
      productId,
      sellerId,
    });
    if (!eligible) {
      const error = new Error('Rating requires a delivered purchase from this buyer');
      error.statusCode = 403;
      error.code = 'FORBIDDEN';
      throw error;
    }

    let targetSellerId = sellerId;
    if (productId) {
      const product = await this.productRepository.findById(productId);
      if (!product) {
        const error = new Error('Product not found');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      targetSellerId = product.seller_id;
    } else {
      const seller = await this.profileRepository.findById(sellerId);
      if (!seller) {
        const error = new Error('Seller not found');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      if (typeof this.profileRepository.getRoleNames === 'function') {
        const roles = await this.profileRepository.getRoleNames(sellerId);
        if (!roles.includes('seller')) {
          const error = new Error('Target profile is not a seller');
          error.statusCode = 404;
          error.code = 'NOT_FOUND';
          throw error;
        }
      }
    }

    const result = await this.transactionManager.run(async (transaction) => {
      const duplicate = await this.ratingRepository.findDuplicate(
        { buyerId, productId, sellerId },
        { transaction }
      );
      if (duplicate) {
        const error = new Error('You have already rated this target');
        error.statusCode = 409;
        error.code = 'CONFLICT';
        throw error;
      }

      const created = await this.ratingRepository.create(
        { buyerId, orderId, productId, sellerId, rating, title, comment },
        { transaction }
      );

      await this.outboxRepository.enqueue(
        buildRatingReceivedEvent({
          ratingId: created.id,
          sellerId: targetSellerId,
          score: created.rating,
          productId,
          orderId,
        }),
        { transaction }
      );

      if (this.recordAuditEventUseCase) {
        await this.recordAuditEventUseCase.execute(
          {
            actor_id: buyerId,
            event_type: AUDIT_EVENT_TYPES.BUSINESS_STATE,
            action: AUDIT_ACTIONS.RATING_CREATED,
            entity_type: 'rating',
            entity_id: created.id,
            outcome: AUDIT_OUTCOMES.SUCCESS,
            changes: { product_id: productId, seller_id: sellerId, rating: created.rating },
          },
          { transaction }
        );
      }
      return created;
    });

    return { data: result.toJSON(), meta: { timestamp: new Date().toISOString() } };
  }
}
