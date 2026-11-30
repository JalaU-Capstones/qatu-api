export class GetProductRatingsUseCase {
  constructor({ ratingRepository, productRepository }) {
    if (!ratingRepository) throw new Error('ratingRepository is required');
    if (!productRepository) throw new Error('productRepository is required');
    this.ratingRepository = ratingRepository;
    this.productRepository = productRepository;
  }

  async execute({ productId, page = 1, limit = 20 }) {
    const product = await this.productRepository.findById(productId);
    if (!product) {
      const error = new Error('Product not found');
      error.statusCode = 404;
      error.code = 'NOT_FOUND';
      throw error;
    }
    const result = await this.ratingRepository.listByProduct(productId, { page, limit });
    const totalPages = result.total === 0 ? 0 : Math.ceil(result.total / result.limit);
    return {
      data: result.items.map((item) => item.toJSON()),
      meta: {
        page: result.page,
        per_page: result.limit,
        limit: result.limit,
        total: result.total,
        total_pages: totalPages,
        timestamp: new Date().toISOString(),
      },
    };
  }
}
