import { Email } from '../../domain/value-objects/Email.js';

export const PASSWORD_RECOVERY_GENERIC_MESSAGE =
  'Si el correo electrónico está registrado, recibirás un enlace para restablecer tu contraseña.';

export class RequestPasswordRecoveryUseCase {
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
   * Requests a password recovery email.
   *
   * ADR-022: the response MUST be identical whether or not the email is
   * registered. Provider failures are swallowed here (never surfaced to the
   * caller) so an attacker cannot use them as an account-enumeration oracle.
   *
   * @param {Object} params
   * @param {string} params.email
   * @returns {Promise<{ message: string, delivered: boolean }>}
   */
  async execute({ email } = {}) {
    const emailVO = new Email(email);

    let delivered = true;
    try {
      await this.authService.requestPasswordRecovery(emailVO.getValue());
    } catch {
      // Intentionally ignored: see ADR-022 anti-enumeration rule.
      delivered = false;
    }

    return {
      message: PASSWORD_RECOVERY_GENERIC_MESSAGE,
      delivered,
    };
  }
}
