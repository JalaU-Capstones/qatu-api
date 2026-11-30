export class IRatingRepository {
  constructor() {
    if (this.constructor === IRatingRepository || new.target === IRatingRepository) {
      throw new Error('IRatingRepository cannot be instantiated');
    }
  }

  // eslint-disable-next-line no-unused-vars
  async findDuplicate(criteria, options) {
    throw new Error('Method not implemented');
  }

  // eslint-disable-next-line no-unused-vars
  async create(data, options) {
    throw new Error('Method not implemented');
  }

  // eslint-disable-next-line no-unused-vars
  async listByProduct(productId, options) {
    throw new Error('Method not implemented');
  }

  // eslint-disable-next-line no-unused-vars
  async listBySeller(sellerId, options) {
    throw new Error('Method not implemented');
  }
}
