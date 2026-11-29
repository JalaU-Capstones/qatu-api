import { ROLES } from '../../domain/constants/roles.js';

/**
 * Resolves role names from a ProfileRepository and throws a 403 FORBIDDEN error
 * if the user has the `admin` role.
 *
 * @param {object|undefined} profileRepository
 * @param {string|undefined} userId
 * @param {string} [message='Administrators cannot perform this action']
 */
export async function assertNotAdmin(
  profileRepository,
  userId,
  message = 'Administrators cannot perform this action'
) {
  if (!profileRepository || !userId) return;

  let roleNames = [];
  if (typeof profileRepository.getRoleNames === 'function') {
    roleNames = (await profileRepository.getRoleNames(userId)) || [];
  } else if (typeof profileRepository.findById === 'function') {
    const profile = await profileRepository.findById(userId);
    roleNames = (profile?.roles || []).map((r) => r?.name).filter(Boolean);
  }

  if (roleNames.includes(ROLES.ADMIN)) {
    const err = new Error(message);
    err.code = 'FORBIDDEN';
    err.statusCode = 403;
    throw err;
  }
}
