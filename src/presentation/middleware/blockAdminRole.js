import { ROLES } from '../../domain/constants/roles.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';

/**
 * Reusable middleware that blocks authenticated users with the `admin` role
 * from accessing non-admin operations (cart, purchases, order creation, product CRUD).
 * MUST run AFTER `authMiddleware` (which populates `req.user.id`).
 *
 * @param {Object} [options]
 * @param {import('../../infrastructure/persistence/repositories/ProfileRepository.js').ProfileRepository} [options.profileRepository]
 * @param {string} [options.message='Administrators cannot perform this action']
 */
export function blockAdminRole({
  profileRepository = new ProfileRepository(),
  message = 'Administrators cannot perform this action',
} = {}) {
  return async function blockAdminRoleMiddleware(req, res, next) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        const err = new Error('Authentication required');
        err.code = 'UNAUTHORIZED';
        err.statusCode = 401;
        return next(err);
      }

      const roleNames = req.user?.roles || (await profileRepository.getRoleNames(userId));
      req.user.roles = roleNames;

      if (roleNames.includes(ROLES.ADMIN)) {
        const err = new Error(message);
        err.code = 'FORBIDDEN';
        err.statusCode = 403;
        return next(err);
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
