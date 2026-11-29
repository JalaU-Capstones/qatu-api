import { Router } from 'express';
import { ListAuditLogsUseCase } from '../../application/use-cases/ListAuditLogsUseCase.js';
import { AuditLogRepository } from '../../infrastructure/persistence/repositories/AuditLogRepository.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';
import { AdminAuditLogController } from '../controllers/AdminAuditLogController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireAdminRole } from '../middleware/requireAdminRole.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { adminAuditLogQuerySchema } from '../validators/adminAuditLogSchema.js';

export function createAdminAuditLogRouter({
  auditLogRepository = new AuditLogRepository(),
  profileRepository = new ProfileRepository(),
  listAuditLogsUseCase,
  adminAuditLogController,
  authMiddleware: customAuthMiddleware = authMiddleware,
} = {}) {
  const router = Router();
  const adminOnly = requireAdminRole({ profileRepository });

  const useCase = listAuditLogsUseCase || new ListAuditLogsUseCase({ auditLogRepository });

  const controller =
    adminAuditLogController ||
    new AdminAuditLogController({
      listAuditLogsUseCase: useCase,
    });

  router.get(
    '/',
    customAuthMiddleware,
    adminOnly,
    validateRequest(adminAuditLogQuerySchema, { source: 'query' }),
    (req, res, next) => controller.list(req, res, next)
  );

  return router;
}

export const adminAuditLogRouter = createAdminAuditLogRouter();
