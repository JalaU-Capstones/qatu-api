export class RatingController {
  constructor({ createRatingUseCase, getProductRatingsUseCase, getSellerRatingsUseCase } = {}) {
    if (!createRatingUseCase) throw new Error('createRatingUseCase is required');
    if (!getProductRatingsUseCase) throw new Error('getProductRatingsUseCase is required');
    if (!getSellerRatingsUseCase) throw new Error('getSellerRatingsUseCase is required');
    this.createRatingUseCase = createRatingUseCase;
    this.getProductRatingsUseCase = getProductRatingsUseCase;
    this.getSellerRatingsUseCase = getSellerRatingsUseCase;
  }

  async create(req, res, next) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        const error = new Error('Authentication failed');
        error.statusCode = 401;
        error.code = 'UNAUTHORIZED';
        throw error;
      }
      const body = req.validatedBody || req.body || {};
      const result = await this.createRatingUseCase.execute({
        buyerId: userId,
        orderId: body.order_id,
        productId: body.product_id || null,
        sellerId: body.seller_id || null,
        rating: body.rating,
        title: body.title || null,
        comment: body.comment || null,
      });
      return res.status(201).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async listProduct(req, res, next) {
    try {
      const query = req.validatedQuery || req.query || {};
      const result = await this.getProductRatingsUseCase.execute({
        productId: req.params.productId,
        page: query.page,
        limit: query.limit,
      });
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }

  async listSeller(req, res, next) {
    try {
      const query = req.validatedQuery || req.query || {};
      const result = await this.getSellerRatingsUseCase.execute({
        sellerId: req.params.sellerId,
        page: query.page,
        limit: query.limit,
      });
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }
}
