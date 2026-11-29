import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../app.js';
import { createAdminAuditLogRouter } from '../adminAuditLogRoutes.js';

vi.mock('../../middleware/authMiddleware.js', () => ({
  authMiddleware: (req, _res, next) => {
    if (!req.headers['x-test-user-id']) {
      const err = new Error('Authentication required');
      err.code = 'UNAUTHORIZED';
      err.statusCode = 401;
      return next(err);
    }
    req.user = { id: req.headers['x-test-user-id'] };
    return next();
  },
}));

vi.mock('../../middleware/requireAdminRole.js', () => ({
  requireAdminRole: () => (req, _res, next) => {
    if (req.headers['x-test-role'] !== 'admin') {
      const err = new Error('Admin role required');
      err.code = 'FORBIDDEN';
      err.statusCode = 403;
      return next(err);
    }
    return next();
  },
}));

describe('Admin audit log routes (unit)', () => {
  let app;
  let listAuditLogsUseCase;

  beforeEach(() => {
    listAuditLogsUseCase = { execute: vi.fn() };
    const router = createAdminAuditLogRouter({ listAuditLogsUseCase });
    app = createApp({ adminAuditLogRoutes: router });
  });

  function asAdmin() {
    return { 'x-test-user-id': 'admin-uuid', 'x-test-role': 'admin' };
  }

  it('returns 200 with paginated audit logs for admin', async () => {
    listAuditLogsUseCase.execute.mockResolvedValue({
      data: [
        {
          id: 1,
          actor_id: '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6',
          event_type: 'business.state',
          action: 'order.status.changed',
          entity_type: 'order',
          entity_id: '9449d950-d514-44da-a50f-132da5160001',
          outcome: 'success',
          changes: { status: 'confirmed' },
          created_at: '2026-11-29T18:35:12.000Z',
        },
      ],
      meta: {
        page: 1,
        per_page: 20,
        total: 1,
        total_pages: 1,
        timestamp: '2026-11-29T18:35:12.050Z',
      },
    });

    const response = await request(app)
      .get('/v1/admin/audit-logs')
      .query({
        action: 'order.status.changed',
        event_type: 'business.state',
        page: 1,
        per_page: 20,
      })
      .set(asAdmin());

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].id).toBe(1);
    expect(response.body.meta.total).toBe(1);
    expect(listAuditLogsUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'order.status.changed',
        event_type: 'business.state',
        page: 1,
        per_page: 20,
      })
    );
  });

  it('returns 401 when the caller is unauthenticated', async () => {
    const response = await request(app).get('/v1/admin/audit-logs');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(listAuditLogsUseCase.execute).not.toHaveBeenCalled();
  });

  it('returns 403 when the caller lacks the admin role', async () => {
    const response = await request(app)
      .get('/v1/admin/audit-logs')
      .set({ 'x-test-user-id': 'regular-user', 'x-test-role': 'buyer' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(listAuditLogsUseCase.execute).not.toHaveBeenCalled();
  });

  it('returns 400 when query validation fails (e.g. from >= to)', async () => {
    const response = await request(app)
      .get('/v1/admin/audit-logs')
      .query({
        from: '2026-11-29T20:00:00Z',
        to: '2026-11-29T10:00:00Z',
      })
      .set(asAdmin());

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details[0].field).toBe('from');
    expect(response.body.error.details[0].message).toBe('from must be earlier than to');
    expect(listAuditLogsUseCase.execute).not.toHaveBeenCalled();
  });
});
