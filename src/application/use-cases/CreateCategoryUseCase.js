import { slugify } from '../../domain/utils/slugify.js';
import { CategoryListItemDTO } from '../dtos/CategoryListDTO.js';

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function validateCategoryName(name) {
  const trimmedName = typeof name === 'string' ? name.trim() : '';
  if (trimmedName.length < 2 || trimmedName.length > 80) {
    throw createHttpError(
      400,
      'VALIDATION_ERROR',
      'Category name must be between 2 and 80 characters.'
    );
  }
  return trimmedName;
}

async function resolveCategorySlug(repository, name, slug) {
  if (slug) {
    const resolvedSlug = slug.trim().toLowerCase();
    if (await repository.findBySlug(resolvedSlug)) {
      throw createHttpError(409, 'CONFLICT', 'A category with this slug already exists');
    }
    return resolvedSlug;
  }

  let baseSlug = slugify(name);
  if (baseSlug.length < 2) baseSlug = `${baseSlug}-cat`;

  let resolvedSlug = baseSlug;
  let suffix = 2;
  while (await repository.findBySlug(resolvedSlug)) {
    const suffixString = `-${suffix}`;
    resolvedSlug = `${baseSlug.slice(0, 100 - suffixString.length)}${suffixString}`;
    suffix += 1;
  }
  return resolvedSlug;
}

async function validateParentCategory(repository, parentId) {
  if (!parentId) return;
  if (!(await repository.findById(parentId))) {
    throw createHttpError(404, 'NOT_FOUND', 'Parent category not found');
  }
}

export class CreateCategoryUseCase {
  /**
   * @param {Object} dependencies
   * @param {import('../../domain/repositories/ICategoryRepository.js').ICategoryRepository} dependencies.categoryRepository
   */
  constructor({ categoryRepository } = {}) {
    if (!categoryRepository) {
      throw new Error('categoryRepository is required');
    }
    this.categoryRepository = categoryRepository;
  }

  async execute({ name, slug, description = null, parent_id = null } = {}) {
    const trimmedName = validateCategoryName(name);

    const existingByName = await this.categoryRepository.findByName(trimmedName);
    if (existingByName) {
      throw createHttpError(409, 'CONFLICT', 'A category with this name already exists');
    }

    const resolvedSlug = await resolveCategorySlug(this.categoryRepository, trimmedName, slug);
    await validateParentCategory(this.categoryRepository, parent_id);

    const created = await this.categoryRepository.create({
      name: trimmedName,
      slug: resolvedSlug,
      description: description ? description.trim() : null,
      parent_id: parent_id || null,
    });

    return {
      data: new CategoryListItemDTO(created).toJSON(),
      meta: { timestamp: new Date().toISOString() },
    };
  }
}
