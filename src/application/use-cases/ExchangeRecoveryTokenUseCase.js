export class ExchangeRecoveryTokenUseCase {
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
   * Verifies a one-time recovery credential server-side (ADR-022).
   *
   * @param {Object} params
   * @param {string} params.tokenHash
   * @param {'recovery'} [params.type='recovery']
   * @returns {Promise<{ accessToken: string, refreshToken: string, user: { id: string, email: string|null } }>}
   */
  async execute({ tokenHash, type = 'recovery' } = {}) {
    if (!tokenHash || typeof tokenHash !== 'string') {
      const err = new Error('Recovery token is required');
      err.code = 'INVALID_OR_EXPIRED_RECOVERY_TOKEN';
      err.statusCode = 401;
      throw err;
    }

    return this.authService.verifyRecoveryToken({ tokenHash, type });
  }
}
