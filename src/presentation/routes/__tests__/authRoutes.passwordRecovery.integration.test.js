import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { supabase } from '../../../infrastructure/config/supabase.js';
import { createAuthRouter } from '../authRoutes.js';

vi.mock('../../../infrastructure/config/supabase.js', () => ({
  supabase: {
    auth: {
      getUser: vi.fn(),
    },
  },
}));

const RECOVERY_USER_ID = '70bad968-8a66-4490-badf-3cc12438c053';
const ACCESS_TOKEN = 'unit-test-access-token';
const CSRF_TOKEN = 'unit-test-csrf-token';
const TOKEN_HASH = 'unit-test-recovery-token-hash-value';

describe('Password recovery routes (ADR-022)', () => {
  let app;
  let authService;
  let recordAuditEventUseCase;

  function buildApp() {
    const router = createAuthRouter({
      authService,
      profileRepository: { findById: vi.fn().mockResolvedValue(null) },
      auditLogRepository: { append: vi.fn() },
      auditFileSink: null,
      recordAuditEventUseCase,
    });

    return createApp({ authRoutes: router, recordAuditEventUseCase });
  }

  beforeEach(() => {
    vi.clearAllMocks();

    supabase.auth.getUser.mockImplementation(async (token) => {
      // eslint-disable-next-line security/detect-possible-timing-attacks
      if (token === ACCESS_TOKEN) {
        return {
          data: {
            user: {
              id: RECOVERY_USER_ID,
              email: 'buyer@example.com',
              role: 'authenticated',
              user_metadata: { role: 'buyer' },
            },
          },
          error: null,
        };
      }
      return { data: { user: null }, error: new Error('Invalid token') };
    });

    authService = {
      requestPasswordRecovery: vi.fn().mockResolvedValue({ success: true }),
      verifyRecoveryToken: vi.fn().mockResolvedValue({
        accessToken: ACCESS_TOKEN,
        refreshToken: 'unit-test-refresh-token',
        user: { id: RECOVERY_USER_ID, email: 'buyer@example.com' },
      }),
      updateUserPassword: vi.fn().mockResolvedValue({ success: true }),
    };

    recordAuditEventUseCase = { execute: vi.fn().mockResolvedValue(null) };
    app = buildApp();
  });

  describe('POST /v1/auth/forgot-password', () => {
    it('returns the same generic 200 for registered and unknown addresses', async () => {
      const known = await request(app)
        .post('/v1/auth/forgot-password')
        .send({ email: 'buyer@example.com' });
      const unknown = await request(app)
        .post('/v1/auth/forgot-password')
        .send({ email: 'nobody@example.com' });

      expect(known.status).toBe(200);
      expect(unknown.status).toBe(200);
      // Identical payload except for the server timestamp (anti-enumeration).
      expect(known.body.data).toEqual(unknown.body.data);
      expect(known.body.data).toEqual({
        message:
          'Si el correo electrónico está registrado, recibirás un enlace para restablecer tu contraseña.',
      });
      expect(known.body.meta).toEqual({ timestamp: expect.any(String) });
      expect(authService.requestPasswordRecovery).toHaveBeenCalledTimes(2);
      expect(recordAuditEventUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'password_reset.requested' })
      );
      expect(JSON.stringify(recordAuditEventUseCase.execute.mock.calls)).not.toContain(
        'buyer@example.com'
      );
    });

    it('returns 400 for an invalid email and never calls the provider', async () => {
      const response = await request(app)
        .post('/v1/auth/forgot-password')
        .send({ email: 'not-an-email' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(authService.requestPasswordRecovery).not.toHaveBeenCalled();
    });

    it('applies the dedicated 5 req/15 min rate limit', async () => {
      for (let i = 0; i < 5; i += 1) {
        const res = await request(app)
          .post('/v1/auth/forgot-password')
          .send({ email: 'buyer@example.com' });
        expect(res.status).toBe(200);
        expect(res.headers['x-ratelimit-limit']).toBe('5');
      }

      const blocked = await request(app)
        .post('/v1/auth/forgot-password')
        .send({ email: 'buyer@example.com' });

      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('POST /v1/auth/recovery/exchange', () => {
    it('verifies the credential and sets the scoped recovery cookies', async () => {
      const response = await request(app)
        .post('/v1/auth/recovery/exchange')
        .send({ token_hash: TOKEN_HASH, type: 'recovery' });

      expect(response.status).toBe(200);
      expect(authService.verifyRecoveryToken).toHaveBeenCalledWith({
        tokenHash: TOKEN_HASH,
        type: 'recovery',
      });
      const cookies = response.headers['set-cookie'];
      expect(cookies).toHaveLength(4);
      expect(cookies.join(';')).toContain('recovery_mode=1');
      expect(cookies.join(';')).toContain('HttpOnly');
      expect(response.body).toEqual({
        data: { recovery: true },
        meta: { timestamp: expect.any(String) },
      });
      // Tokens are only delivered via HttpOnly cookies, never the body.
      expect(JSON.stringify(response.body)).not.toContain(ACCESS_TOKEN);
    });

    it('returns 401 INVALID_OR_EXPIRED_RECOVERY_TOKEN for expired or replayed credentials', async () => {
      authService.verifyRecoveryToken.mockRejectedValue(
        Object.assign(new Error('Invalid or expired recovery token'), {
          code: 'INVALID_OR_EXPIRED_RECOVERY_TOKEN',
          statusCode: 401,
        })
      );

      const response = await request(app)
        .post('/v1/auth/recovery/exchange')
        .send({ token_hash: TOKEN_HASH, type: 'recovery' });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        error: {
          code: 'INVALID_OR_EXPIRED_RECOVERY_TOKEN',
          message: 'Authentication failed',
        },
        meta: { timestamp: expect.any(String) },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    });

    it('rejects a credential whose type is not recovery', async () => {
      const response = await request(app)
        .post('/v1/auth/recovery/exchange')
        .send({ token_hash: TOKEN_HASH, type: 'signup' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(authService.verifyRecoveryToken).not.toHaveBeenCalled();
    });
  });

  describe('recovery session restrictions', () => {
    const recoveryCookies = [
      `access_token=${ACCESS_TOKEN}`,
      `csrf_token=${CSRF_TOKEN}`,
      'recovery_mode=1',
    ];

    it('blocks GET /v1/auth/me with 403 RECOVERY_SESSION_RESTRICTED', async () => {
      const response = await request(app).get('/v1/auth/me').set('Cookie', recoveryCookies);

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('RECOVERY_SESSION_RESTRICTED');
    });

    it('rejects reset-password without X-CSRF-Token', async () => {
      const response = await request(app)
        .post('/v1/auth/reset-password')
        .set('Cookie', recoveryCookies)
        .send({
          new_password: 'NewStrongPassword456!',
          confirm_password: 'NewStrongPassword456!',
        });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('INVALID_CSRF_TOKEN');
      expect(authService.updateUserPassword).not.toHaveBeenCalled();
    });

    it('rejects reset-password with a mismatched X-CSRF-Token', async () => {
      const response = await request(app)
        .post('/v1/auth/reset-password')
        .set('Cookie', recoveryCookies)
        .set('X-CSRF-Token', 'different-token')
        .send({
          new_password: 'NewStrongPassword456!',
          confirm_password: 'NewStrongPassword456!',
        });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('INVALID_CSRF_TOKEN');
    });

    it('updates the password and clears every cookie on success', async () => {
      const response = await request(app)
        .post('/v1/auth/reset-password')
        .set('Cookie', recoveryCookies)
        .set('X-CSRF-Token', CSRF_TOKEN)
        .send({
          new_password: 'NewStrongPassword456!',
          confirm_password: 'NewStrongPassword456!',
        });

      expect(response.status).toBe(200);
      expect(authService.updateUserPassword).toHaveBeenCalledWith(
        RECOVERY_USER_ID,
        'NewStrongPassword456!'
      );
      const cleared = response.headers['set-cookie'].map((cookie) => cookie.split('=')[0]);
      expect(cleared).toEqual(['access_token', 'refresh_token', 'csrf_token', 'recovery_mode']);
      expect(recordAuditEventUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'password_reset.completed',
          actor_id: RECOVERY_USER_ID,
        })
      );
      expect(JSON.stringify(recordAuditEventUseCase.execute.mock.calls)).not.toContain(
        'NewStrongPassword456!'
      );
      expect(JSON.stringify(response.body)).not.toContain('NewStrongPassword456!');
    });

    it('rejects a weak new password with 400 before touching Supabase', async () => {
      const response = await request(app)
        .post('/v1/auth/reset-password')
        .set('Cookie', recoveryCookies)
        .set('X-CSRF-Token', CSRF_TOKEN)
        .send({ new_password: 'weak', confirm_password: 'weak' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(authService.updateUserPassword).not.toHaveBeenCalled();
    });

    it('rejects a mismatched confirmation with 400', async () => {
      const response = await request(app)
        .post('/v1/auth/reset-password')
        .set('Cookie', recoveryCookies)
        .set('X-CSRF-Token', CSRF_TOKEN)
        .send({
          new_password: 'NewStrongPassword456!',
          confirm_password: 'DifferentPassword456!',
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(authService.updateUserPassword).not.toHaveBeenCalled();
    });

    it('requires authentication to reset the password', async () => {
      const response = await request(app)
        .post('/v1/auth/reset-password')
        .set('Cookie', [`csrf_token=${CSRF_TOKEN}`])
        .set('X-CSRF-Token', CSRF_TOKEN)
        .send({
          new_password: 'NewStrongPassword456!',
          confirm_password: 'NewStrongPassword456!',
        });

      expect(response.status).toBe(401);
      expect(authService.updateUserPassword).not.toHaveBeenCalled();
    });
  });
});
