import { Router } from 'express';
import { CreateRatingUseCase } from '../../application/use-cases/CreateRatingUseCase.js';
import { GetProductRatingsUseCase } from '../../application/use-cases/GetProductRatingsUseCase.js';
import { GetSellerRatingsUseCase } from '../../application/use-cases/GetSellerRatingsUseCase.js';
import { RatingEligibilityService } from '../../domain/services/RatingEligibilityService.js';
import { AuditFileSink } from '../../infrastructure/logging/AuditFileSink.js';
import { SequelizeTransactionManager } from '../../infrastructure/persistence/SequelizeTransactionManager.js';
import { AuditLogRepository } from '../../infrastructure/persistence/repositories/AuditLogRepository.js';
import { OrderRepository } from '../../infrastructure/persistence/repositories/OrderRepository.js';
import { OutboxRepository } from '../../infrastructure/persistence/repositories/OutboxRepository.js';
import { ProductRepository } from '../../infrastructure/persistence/repositories/ProductRepository.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';
import { RatingRepository } from '../../infrastructure/persistence/repositories/RatingRepository.js';
import { RecordAuditEventUseCase } from '../../application/use-cases/RecordAuditEventUseCase.js';
import { RatingController } from '../controllers/RatingController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireBuyerRole } from '../middleware/requireBuyerRole.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  createRatingSchema,
  productRatingParamSchema,
  ratingPaginationSchema,
  sellerRatingParamSchema,
} from '../validators/ratingSchema.js';

export function createRatingRouter({
  ratingRepository = new RatingRepository(),
  productRepository = new ProductRepository(),
  profileRepository = new ProfileRepository(),
  orderRepository = new OrderRepository(),
  outboxRepository = new OutboxRepository(),
  createRatingUseCase,
  getProductRatingsUseCase,
  getSellerRatingsUseCase,
  ratingController,
  recordAuditEventUseCase,
} = {}) {
  const router = Router();
  const recordAuditUC =
    recordAuditEventUseCase ||
    new RecordAuditEventUseCase({
      auditLogRepository: new AuditLogRepository(),
      auditFileSink: new AuditFileSink(),
    });
  const eligibilityService = new RatingEligibilityService({
    orderRepository,
    productRepository,
    profileRepository,
  });

  const createUC =
    createRatingUseCase ||
    new CreateRatingUseCase({
      transactionManager: new SequelizeTransactionManager(),
      ratingRepository,
      productRepository,
      profileRepository,
      outboxRepository,
      eligibilityService,
      recordAuditEventUseCase: recordAuditUC,
    });
  const productUC =
    getProductRatingsUseCase ||
    new GetProductRatingsUseCase({ ratingRepository, productRepository });
  const sellerUC =
    getSellerRatingsUseCase || new GetSellerRatingsUseCase({ ratingRepository, profileRepository });
  const controller =
    ratingController ||
    new RatingController({
      createRatingUseCase: createUC,
      getProductRatingsUseCase: productUC,
      getSellerRatingsUseCase: sellerUC,
    });

  router.post(
    '/ratings',
    authMiddleware,
    requireBuyerRole({ profileRepository }),
    validateRequest(createRatingSchema),
    (req, res, next) => controller.create(req, res, next)
  );

  router.get(
    '/products/:productId/ratings',
    validateRequest(productRatingParamSchema, { source: 'params' }),
    validateRequest(ratingPaginationSchema, { source: 'query' }),
    (req, res, next) => controller.listProduct(req, res, next)
  );

  router.get(
    '/sellers/:sellerId/ratings',
    validateRequest(sellerRatingParamSchema, { source: 'params' }),
    validateRequest(ratingPaginationSchema, { source: 'query' }),
    (req, res, next) => controller.listSeller(req, res, next)
  );

  return router;
}

export const ratingRouter = createRatingRouter();
