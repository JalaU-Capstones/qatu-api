import { Password } from '../../domain/value-objects/Password.js';

export class ResetPasswordUseCase {
  /**
   * @param {Object} dependencies
   * @param {import('../ports/IAuthService.js').IAuthService} dependencies.authService
   */
  constructor({ authService } = {}) {
    if (!authService) {
      throw new Error('authService is required');
    }
    this.authService = authService;
  }

  /**
   * Sets a new password for an authenticated recovery session. The current
   * password is not required (ADR-022, recovery-specific password update).
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.newPassword
   * @param {string} params.confirmPassword
   * @returns {Promise<{ success: true }>}
   */
  async execute({ userId, newPassword, confirmPassword } = {}) {
    if (!userId || typeof userId !== 'string') {
      const err = new Error('Authenticated recovery session is required');
      err.code = 'UNAUTHORIZED';
      err.statusCode = 401;
      throw err;
    }

    if (newPassword !== confirmPassword) {
      const err = new Error('Passwords do not match');
      err.code = 'PASSWORD_MISMATCH';
      err.statusCode = 400;
      throw err;
    }

    // Defense in depth: the route validates with Joi, the domain still enforces
    // the canonical password policy (single source of truth: Password VO).
    const passwordVO = new Password(newPassword);

    await this.authService.updateUserPassword(userId, passwordVO.getValue());

    return { success: true };
  }
}
