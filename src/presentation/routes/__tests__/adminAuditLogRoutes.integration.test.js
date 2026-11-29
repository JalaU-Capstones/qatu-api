import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditEvent } from '../../../domain/entities/AuditEvent.js';
import { createMigratedTestDatabase } from '../../../infrastructure/persistence/__tests__/helpers/migratedTestDatabase.js';
import { AuditLogRepository } from '../../../infrastructure/persistence/repositories/AuditLogRepository.js';
import { ProfileRepository } from '../../../infrastructure/persistence/repositories/ProfileRepository.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import { createAdminAuditLogRouter } from '../adminAuditLogRoutes.js';

describe('Admin Audit Log Routes (integration, real PostgreSQL)', { timeout: 60_000 }, () => {
  let database;
  let sequelize;
  let app;
  let auditLogRepository;
  let profileRepository;

  const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
  const BUYER_ID = '22222222-2222-4222-8222-222222222222';
  const TARGET_ORDER = '33333333-3333-4333-8333-333333333333';

  beforeAll(async () => {
    database = await createMigratedTestDatabase('audit_api_integration');
    ({ sequelize } = database);

    auditLogRepository = new AuditLogRepository({ db: sequelize });
    profileRepository = new ProfileRepository({ db: sequelize });

    // Build Express app with fake authMiddleware matching test headers and real requireAdminRole
    const fakeAuthMiddleware = (req, _res, next) => {
      const userId = req.headers['x-user-id'];
      if (!userId) {
        const err = new Error('Authentication required');
        err.code = 'UNAUTHORIZED';
        err.statusCode = 401;
        return next(err);
      }
      req.user = { id: userId };
      return next();
    };

    const adminRouter = createAdminAuditLogRouter({
      auditLogRepository,
      profileRepository,
      authMiddleware: fakeAuthMiddleware,
    });

    app = express();
    app.use(express.json());
    app.use('/v1/admin/audit-logs', adminRouter);
    app.use(errorHandler);
  }, 120_000);

  afterAll(async () => {
    await database?.close();
  });

  beforeEach(async () => {
    await sequelize.query('DELETE FROM public.audit_logs;');
    await sequelize.query('DELETE FROM public.user_roles;');
    await sequelize.query('DELETE FROM public.profiles;');
    await sequelize.query('DELETE FROM auth.users;');

    // Seed roles if missing
    await sequelize.query(`
      INSERT INTO public.roles (name, description) VALUES
        ('admin', 'Administrator'),
        ('buyer', 'Buyer')
      ON CONFLICT (name) DO NOTHING;
    `);

    // Create auth users (triggers public.profiles creation with default buyer role)
    await sequelize.query(`
      INSERT INTO auth.users (id, email) VALUES
        ('${ADMIN_ID}', 'admin@example.com'),
        ('${BUYER_ID}', 'buyer@example.com');
    `);

    // Assign admin role to ADMIN_ID
    await sequelize.query(`
      INSERT INTO public.user_roles (profile_id, role_id)
      SELECT '${ADMIN_ID}', r.id FROM public.roles r WHERE r.name = 'admin'
      ON CONFLICT DO NOTHING;
    `);

    // Seed audit logs
    await auditLogRepository.append(
      new AuditEvent({
        actor_id: ADMIN_ID,
        event_type: 'business.state',
        action: 'order.status.changed',
        entity_type: 'order',
        entity_id: TARGET_ORDER,
        outcome: 'success',
        changes: { status: { from: 'pending', to: 'confirmed' } },
        request_id: 'req-corr-999',
        created_at: new Date('2026-11-29T12:00:00.000Z'),
      })
    );

    await auditLogRepository.append(
      new AuditEvent({
        actor_id: BUYER_ID,
        event_type: 'security.authentication',
        action: 'authentication.succeeded',
        entity_type: 'session',
        entity_id: null,
        outcome: 'success',
        changes: { method: 'password' },
        request_id: 'req-corr-1000',
        created_at: new Date('2026-11-29T14:00:00.000Z'),
      })
    );
  });

  it('returns 401 UNAUTHORIZED when no user header is provided', async () => {
    const res = await request(app).get('/v1/admin/audit-logs');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 403 FORBIDDEN when user is authenticated but not an admin', async () => {
    const res = await request(app).get('/v1/admin/audit-logs').set('x-user-id', BUYER_ID);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.message).toContain('Admin role required');
  });

  it('returns 200 with standard envelope and never leaks secrets or internal fields', async () => {
    const res = await request(app).get('/v1/admin/audit-logs').set('x-user-id', ADMIN_ID);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('meta');

    expect(res.body.meta.total).toBe(2);
    expect(res.body.meta.page).toBe(1);
    expect(res.body.meta.per_page).toBe(20);
    expect(res.body.meta.total_pages).toBe(1);
    expect(res.body.meta.timestamp).toBeDefined();

    expect(res.body.data).toHaveLength(2);
    const first = res.body.data[0];
    expect(first.id).toBeDefined();
    expect(first.action).toBeDefined();
    expect(first.entity_type).toBeDefined();
    expect(first.created_at).toBeDefined();

    // Sensitive sink-only metadata MUST NOT leak
    expect(first.request_id).toBeUndefined();
    expect(first.ip_address).toBeUndefined();
    expect(first.user_agent).toBeUndefined();
  });

  it('filters by event_type and action properly', async () => {
    const res = await request(app)
      .get('/v1/admin/audit-logs')
      .query({
        event_type: 'business.state',
        action: 'order.status.changed',
      })
      .set('x-user-id', ADMIN_ID);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].action).toBe('order.status.changed');
    expect(res.body.data[0].entity_id).toBe(TARGET_ORDER);
  });

  it('returns 400 VALIDATION_ERROR on invalid date bounds (from >= to)', async () => {
    const res = await request(app)
      .get('/v1/admin/audit-logs')
      .query({
        from: '2026-11-29T18:00:00Z',
        to: '2026-11-29T12:00:00Z',
      })
      .set('x-user-id', ADMIN_ID);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('from');
    expect(res.body.error.details[0].message).toBe('from must be earlier than to');
  });
});
