/**
 * @interface IAuthService
 */
export class IAuthService {
  /**
   * Registers a new user account with external auth provider (Supabase Auth).
   * @param {Object} params
   * @param {string} params.email
   * @param {string} params.password
   * @param {string} params.role
   * @param {Object} [params.metadata]
   * @returns {Promise<{ id: string, email: string, session?: Object }>}
   */
  async registerUser(params) {
    throw new Error(`Method not implemented with ${params}`);
  }

  /**
   * Authenticates a user with email and password.
   * @param {Object} params
   * @param {string} params.email
   * @param {string} params.password
   * @returns {Promise<{ id: string, email: string, created_at: string, token: string, user_metadata?: Object }>}
   */
  async loginUser(params) {
    throw new Error(`Method not implemented with ${params}`);
  }

  /**
   * Checks if an email is already registered.
   * @param {string} email
   * @returns {Promise<boolean>}
   */
  async emailExists(email) {
    throw new Error(`Method not implemented with ${email}`);
  }

  /**
   * Requests a Supabase password recovery email. Implementations MUST NOT
   * reveal whether the email is registered (ADR-022 anti-enumeration rule).
   *
   * @param {string} email
   * @returns {Promise<{ success: boolean }>}
   */
  async requestPasswordRecovery(email) {
    throw new Error(`Method not implemented with ${email}`);
  }

  /**
   * Verifies a one-time Supabase recovery credential server-side and returns
   * the resulting session so the presentation layer can set HttpOnly cookies.
   *
   * @param {Object} params
   * @param {string} params.tokenHash
   * @param {'recovery'} [params.type='recovery']
   * @returns {Promise<{ accessToken: string, refreshToken: string, user: { id: string, email: string|null } }>}
   */
  async verifyRecoveryToken(params) {
    throw new Error(`Method not implemented with ${params?.type}`);
  }

  /**
   * Updates a user's password using the Supabase admin API.
   *
   * @param {string} userId
   * @param {string} newPassword
   * @returns {Promise<{ success: boolean }>}
   */
  async updateUserPassword(userId, newPassword) {
    throw new Error(`Method not implemented for user ${userId} (${typeof newPassword})`);
  }
}
