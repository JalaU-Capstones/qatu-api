function normalizeText(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : (value ?? fallback);
}

function normalizeCurrency(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().toUpperCase() : 'USD';
}

function normalizeAttributes(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export class CreateProductRequestDTO {
  /**
   * @param {Object} input
   * @param {string} input.sellerId          - Injected by the controller from req.user.id
   * @param {string} input.name
   * @param {string} [input.slug]
   * @param {string} [input.description]
   * @param {number} input.price
   * @param {string} [input.currency='USD']
   * @param {number} [input.stock=0]
   * @param {string} input.categoryId        - UUID
   * @param {Object} [input.attributes={}]
   */
  constructor(input = {}) {
    const rawCategoryId = input.categoryId ?? input.category_id;
    const rawAttributes = input.attributes ?? {};

    this.sellerId = normalizeText(input.sellerId);
    this.name = normalizeText(input.name);
    this.slug = normalizeText(input.slug);
    this.description = normalizeText(input.description, null);
    this.price = input.price != null ? Number(input.price) : 0;
    this.currency = normalizeCurrency(input.currency);
    this.stock = input.stock != null ? Number(input.stock) : 0;
    this.categoryId = normalizeText(rawCategoryId);
    this.attributes = normalizeAttributes(rawAttributes);
  }
}
