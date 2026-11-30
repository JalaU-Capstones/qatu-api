import { ROLES } from '../../domain/constants/roles.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';

export function requireBuyerRole({ profileRepository = new ProfileRepository() } = {}) {
  return async function requireBuyerRoleMiddleware(req, res, next) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        const error = new Error('Authentication required');
        error.code = 'UNAUTHORIZED';
        error.statusCode = 401;
        return next(error);
      }

      const roles = await profileRepository.getRoleNames(userId);
      req.user.roles = roles;

      if (roles.length !== 1 || roles[0] !== ROLES.BUYER) {
        const error = new Error('Only buyers may submit ratings');
        error.code = 'FORBIDDEN';
        error.statusCode = 403;
        return next(error);
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
