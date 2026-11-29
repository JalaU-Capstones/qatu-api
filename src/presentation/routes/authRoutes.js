import express, { Router } from 'express';
import { ExchangeOAuthTokenUseCase } from '../../application/use-cases/ExchangeOAuthTokenUseCase.js';
import { GetCurrentUserUseCase } from '../../application/use-cases/GetCurrentUserUseCase.js';
import { LoginUseCase } from '../../application/use-cases/LoginUseCase.js';
import { LogoutUseCase } from '../../application/use-cases/LogoutUseCase.js';
import { RecordAuditEventUseCase } from '../../application/use-cases/RecordAuditEventUseCase.js';
import { RefreshSessionUseCase } from '../../application/use-cases/RefreshSessionUseCase.js';
import { RegisterBuyerUseCase } from '../../application/use-cases/RegisterBuyerUseCase.js';
import { SupabaseAuthService } from '../../infrastructure/auth/SupabaseAuthService.js';
import { supabase } from '../../infrastructure/config/supabase.js';
import { AuditFileSink } from '../../infrastructure/logging/AuditFileSink.js';
import { AuditLogRepository } from '../../infrastructure/persistence/repositories/AuditLogRepository.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';
import { AuthController } from '../controllers/AuthController.js';
import { OAuthController } from '../controllers/OAuthController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { createRefreshLimiter, oauthExchangeLimiter } from '../middleware/rateLimiter.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { loginSchema } from '../validators/LoginSchema.js';
import { oauthExchangeSchema } from '../validators/oauthExchangeSchema.js';
import { registerSchema } from '../validators/registerSchema.js';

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

  return router;
}

export const authRouter = createAuthRouter();
