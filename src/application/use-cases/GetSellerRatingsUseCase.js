export class GetSellerRatingsUseCase {
  constructor({ ratingRepository, profileRepository }) {
    if (!ratingRepository) throw new Error('ratingRepository is required');
    if (!profileRepository) throw new Error('profileRepository is required');
    this.ratingRepository = ratingRepository;
    this.profileRepository = profileRepository;
  }

  async execute({ sellerId, page = 1, limit = 20 }) {
    const seller = await this.profileRepository.findById(sellerId);
    if (!seller) {
      const error = new Error('Seller not found');
      error.statusCode = 404;
      error.code = 'NOT_FOUND';
      throw error;
    }
    const result = await this.ratingRepository.listBySeller(sellerId, { page, limit });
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
