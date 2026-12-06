import { FullName } from '../../domain/value-objects/FullName.js';
import { ProfileResponseDTO, UpdateProfileRequestDTO } from '../dtos/ProfileDTO.js';

const MAX_BIO_LENGTH = 500;
const MAX_AVATAR_PATH_LENGTH = 500;
const MIN_LOCALE_LENGTH = 2;
const MAX_LOCALE_LENGTH = 20;
const AVATAR_STORAGE_REGEX = /^avatars\/[a-zA-Z0-9/_-]+\.(?:jpg|jpeg|png|webp)$/i;
const AVATAR_URL_REGEX = /^https?:\/\/[^\s<>"']+$/i;

export function isValidAvatarPath(value) {
  if (typeof value !== 'string' || value.includes('..')) {
    return false;
  }
  return AVATAR_STORAGE_REGEX.test(value) || AVATAR_URL_REGEX.test(value);
}

function createValidationError(message) {
  const err = new Error(message);
  err.code = 'VALIDATION_ERROR';
  err.statusCode = 400;
  return err;
}

function validateFullName(value) {
  try {
    return new FullName(value).getValue();
  } catch (err) {
    throw createValidationError(err.message);
  }
}

function validateBio(value) {
  if (value !== null && typeof value !== 'string') {
    throw createValidationError('Bio must be a string.');
  }
  if (typeof value === 'string' && value.length > MAX_BIO_LENGTH) {
    throw createValidationError(`Bio must be at most ${MAX_BIO_LENGTH} characters long.`);
  }
  return value;
}

function validateAvatarPath(value) {
  if (value !== null && typeof value !== 'string') {
    throw createValidationError('Avatar path must be a string.');
  }
  if (typeof value === 'string') {
    if (value.length > MAX_AVATAR_PATH_LENGTH) {
      throw createValidationError(
        `Avatar path must be at most ${MAX_AVATAR_PATH_LENGTH} characters long.`
      );
    }
    if (!isValidAvatarPath(value)) {
      throw createValidationError('Avatar path must be a valid storage path or URL.');
    }
  }
  return value;
}

function validateLocale(value) {
  if (
    typeof value !== 'string' ||
    value.length < MIN_LOCALE_LENGTH ||
    value.length > MAX_LOCALE_LENGTH
  ) {
    throw createValidationError(
      `Locale must be between ${MIN_LOCALE_LENGTH} and ${MAX_LOCALE_LENGTH} characters long.`
    );
  }
  return value;
}

function validateUpdates(updates) {
  const validatedUpdates = {};
  if (updates.full_name !== undefined) {
    validatedUpdates.full_name = validateFullName(updates.full_name);
  }
  if (updates.bio !== undefined) validatedUpdates.bio = validateBio(updates.bio);
  if (updates.avatar_path !== undefined) {
    validatedUpdates.avatar_path = validateAvatarPath(updates.avatar_path);
  }
  if (updates.locale !== undefined) validatedUpdates.locale = validateLocale(updates.locale);
  if (Object.keys(validatedUpdates).length === 0) {
    throw createValidationError('At least one profile field must be provided');
  }
  return validatedUpdates;
}

export class UpdateProfileUseCase {
  /**
   * @param {Object} dependencies
   * @param {import('../../domain/repositories/IProfileRepository.js').IProfileRepository} dependencies.profileRepository
   */
  constructor({ profileRepository } = {}) {
    if (!profileRepository) {
      throw new Error('profileRepository is required');
    }
    this.profileRepository = profileRepository;
  }

  /**
   * Partially updates the authenticated user's profile.
   *
   * @param {UpdateProfileRequestDTO | Object} input
   * @returns {Promise<{ data: Object, meta: { timestamp: string } }>}
   */
  async execute(input) {
    const dto =
      input instanceof UpdateProfileRequestDTO ? input : new UpdateProfileRequestDTO(input);
    const { userId, targetUserId, requestingUserId, updates } = dto;
    const resolvedTargetId = targetUserId || userId;

    if (!resolvedTargetId || !requestingUserId) {
      const err = new Error('Authentication failed');
      err.code = 'UNAUTHORIZED';
      err.statusCode = 401;
      throw err;
    }

    if (requestingUserId !== resolvedTargetId) {
      const err = new Error('You do not have permission to update this profile');
      err.code = 'FORBIDDEN';
      err.statusCode = 403;
      throw err;
    }

    const validatedUpdates = validateUpdates(updates);

    const updatedProfile = await this.profileRepository.update(resolvedTargetId, validatedUpdates);
    if (!updatedProfile) {
      const err = new Error('Profile not found');
      err.code = 'NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    return new ProfileResponseDTO(updatedProfile).toJSON();
  }
}
