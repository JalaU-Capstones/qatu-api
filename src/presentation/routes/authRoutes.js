import express, { Router } from 'express';
import { ExchangeOAuthTokenUseCase } from '../../application/use-cases/ExchangeOAuthTokenUseCase.js';
import { ExchangeRecoveryTokenUseCase } from '../../application/use-cases/ExchangeRecoveryTokenUseCase.js';
import { GetCurrentUserUseCase } from '../../application/use-cases/GetCurrentUserUseCase.js';
import { LoginUseCase } from '../../application/use-cases/LoginUseCase.js';
import { LogoutUseCase } from '../../application/use-cases/LogoutUseCase.js';
import { RecordAuditEventUseCase } from '../../application/use-cases/RecordAuditEventUseCase.js';
import { RefreshSessionUseCase } from '../../application/use-cases/RefreshSessionUseCase.js';
import { RegisterBuyerUseCase } from '../../application/use-cases/RegisterBuyerUseCase.js';
import { RequestPasswordRecoveryUseCase } from '../../application/use-cases/RequestPasswordRecoveryUseCase.js';
import { ResetPasswordUseCase } from '../../application/use-cases/ResetPasswordUseCase.js';
import { SupabaseAuthService } from '../../infrastructure/auth/SupabaseAuthService.js';
import { supabase } from '../../infrastructure/config/supabase.js';
import { AuditFileSink } from '../../infrastructure/logging/AuditFileSink.js';
import { AuditLogRepository } from '../../infrastructure/persistence/repositories/AuditLogRepository.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';
import { AuthController } from '../controllers/AuthController.js';
import { OAuthController } from '../controllers/OAuthController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { csrfMiddleware } from '../middleware/csrfMiddleware.js';
import { createRefreshLimiter, oauthExchangeLimiter } from '../middleware/rateLimiter.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { exchangeRecoverySchema } from '../validators/exchangeRecoverySchema.js';
import { forgotPasswordSchema } from '../validators/forgotPasswordSchema.js';
import { loginSchema } from '../validators/LoginSchema.js';
import { oauthExchangeSchema } from '../validators/oauthExchangeSchema.js';
import { registerSchema } from '../validators/registerSchema.js';
import { resetPasswordSchema } from '../validators/resetPasswordSchema.js';

export function createAuthRouter({
  authService = new SupabaseAuthService({ client: supabase }),
  profileRepository = new ProfileRepository(),
  auditLogRepository,
  auditFileSink,
  registerBuyerUseCase,
  loginUseCase,
  getCurrentUserUseCase,
  refreshSessionUseCase,
  logoutUseCase,
  exchangeOAuthTokenUseCase,
  recordAuditEventUseCase,
  requestPasswordRecoveryUseCase,
  exchangeRecoveryTokenUseCase,
  resetPasswordUseCase,
  authController,
  oauthController,
} = {}) {
  const router = Router();

  const registerUC =
    registerBuyerUseCase ||
    new RegisterBuyerUseCase({
      authService,
      profileRepository,
    });

  const loginUC =
    loginUseCase ||
    new LoginUseCase({
      authService,
      profileRepository,
    });

  const getCurrentUserUC =
    getCurrentUserUseCase ||
    new GetCurrentUserUseCase({
      profileRepository,
    });

  const refreshSessionUC =
    refreshSessionUseCase ||
    new RefreshSessionUseCase({
      authService,
      profileRepository,
    });

  const logoutUC =
    logoutUseCase ||
    new LogoutUseCase({
      authService,
    });

  const exchangeOAuthUC =
    exchangeOAuthTokenUseCase ||
    new ExchangeOAuthTokenUseCase({
      authService,
      profileRepository,
    });

  const requestPasswordRecoveryUC =
    requestPasswordRecoveryUseCase ||
    new RequestPasswordRecoveryUseCase({
      authService,
    });

  const exchangeRecoveryUC =
    exchangeRecoveryTokenUseCase ||
    new ExchangeRecoveryTokenUseCase({
      authService,
    });

  const resetPasswordUC =
    resetPasswordUseCase ||
    new ResetPasswordUseCase({
      authService,
    });

  // Wire up audit recording — default to real sinks; allow injection for tests
  const auditRepoInstance = auditLogRepository || new AuditLogRepository();
  const auditSinkInstance = auditFileSink !== undefined ? auditFileSink : new AuditFileSink();
  const recordAuditUC =
    recordAuditEventUseCase ||
    new RecordAuditEventUseCase({
      auditLogRepository: auditRepoInstance,
      auditFileSink: auditSinkInstance,
    });

  const controller =
    authController ||
    new AuthController({
      registerBuyerUseCase: registerUC,
      loginUseCase: loginUC,
      getCurrentUserUseCase: getCurrentUserUC,
      refreshSessionUseCase: refreshSessionUC,
      logoutUseCase: logoutUC,
      recordAuditEventUseCase: recordAuditUC,
      requestPasswordRecoveryUseCase: requestPasswordRecoveryUC,
      exchangeRecoveryTokenUseCase: exchangeRecoveryUC,
      resetPasswordUseCase: resetPasswordUC,
    });

  const oauthCtrl =
    oauthController ||
    new OAuthController({
      exchangeOAuthTokenUseCase: exchangeOAuthUC,
    });

  // Rate limiter specifically for token refresh (100 req/min/IP per ADR-012)
  const refreshLimiter = createRefreshLimiter();

  router.post('/register', validateRequest(registerSchema), (req, res, next) =>
    controller.register(req, res, next)
  );

  router.post(
    '/login',
    express.json({ limit: '1kb' }),
    validateRequest(loginSchema),
    (req, res, next) => controller.login(req, res, next)
  );

  router.post(
    '/oauth/exchange',
    oauthExchangeLimiter,
    validateRequest(oauthExchangeSchema),
    (req, res, next) => oauthCtrl.exchange(req, res, next)
  );

  // POST /v1/auth/refresh — rotación de sesión (no authMiddleware, usa refreshLimiter)
  router.post('/refresh', refreshLimiter, (req, res, next) => controller.refresh(req, res, next));

  // POST /v1/auth/logout — revocación de sesión + clear cookies (204 No Content, no authMiddleware)
  router.post('/logout', (req, res, next) => controller.logout(req, res, next));

  // GET /v1/auth/me — perfil del usuario autenticado (requiere authMiddleware)
  router.get('/me', authMiddleware, (req, res, next) => controller.me(req, res, next));

  // POST /v1/auth/forgot-password — solicitud genérica de recuperación (ADR-022).
  // Rate limiting dedicado (email bombing) se aplica en app.js.
  router.post('/forgot-password', validateRequest(forgotPasswordSchema), (req, res, next) =>
    controller.forgotPassword(req, res, next)
  );

  // POST /v1/auth/recovery/exchange — verifica server-side el token de recuperación.
  router.post('/recovery/exchange', validateRequest(exchangeRecoverySchema), (req, res, next) =>
    controller.exchangeRecovery(req, res, next)
  );

  // POST /v1/auth/reset-password — sesión de recuperación + CSRF obligatorio.
  router.post(
    '/reset-password',
    authMiddleware,
    csrfMiddleware,
    validateRequest(resetPasswordSchema),
    (req, res, next) => controller.resetPassword(req, res, next)
  );

  return router;
}

export const authRouter = createAuthRouter();
