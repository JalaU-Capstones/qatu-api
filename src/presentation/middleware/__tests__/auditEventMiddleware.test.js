import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { auditEventMiddleware } from '../auditEventMiddleware.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const RESOURCE_ID = '22222222-2222-4222-8222-222222222222';

function createTestApp(recordAuditEventUseCase) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: ACTOR_ID };
    next();
  });
  app.use(
    auditEventMiddleware({
      recordAuditEventUseCase,
      logger: { error: vi.fn() },
    })
  );
  app.patch('/v1/profiles/me', (req, res) =>
    req.body?.fail
      ? res.status(500).json({ error: 'failed' })
      : res.json({ data: { id: ACTOR_ID } })
  );
  app.post('/v1/seller-applications', (_req, res) =>
    res.status(201).json({ data: { id: RESOURCE_ID } })
  );
  app.patch('/v1/admin/categories/:categoryId', (_req, res) => res.status(204).send());
  app.post('/v1/products', (_req, res) => res.status(201).json({ data: { id: RESOURCE_ID } }));
  app.get('/v1/admin/reports/sales', (_req, res) => res.json({ data: [] }));
  app.get('/v1/products', (_req, res) => res.json({ data: [] }));
  return app;
}

describe('auditEventMiddleware', () => {
  it('records allowlisted account, seller application, product, category, and report activity', async () => {
    const recordAuditEventUseCase = { execute: vi.fn().mockResolvedValue(null) };
    const app = createTestApp(recordAuditEventUseCase);

    await request(app).patch('/v1/profiles/me').send({ full_name: 'Buyer' }).expect(200);
    await request(app).post('/v1/seller-applications').expect(201);
    await request(app).patch(`/v1/admin/categories/${RESOURCE_ID}`).expect(204);
    await request(app).post('/v1/products').expect(201);
    await request(app).get('/v1/admin/reports/sales').expect(200);

    const events = recordAuditEventUseCase.execute.mock.calls.map(([event]) => event);
    expect(events.map(({ action }) => action)).toEqual([
      'account.profile.updated',
      'seller_application.submitted',
      'admin.resource.changed',
      'business.resource.changed',
      'admin.data.exported',
    ]);
    expect(events[0]).toMatchObject({
      actor_id: ACTOR_ID,
      event_type: 'security.account',
      entity_type: 'profile',
      entity_id: ACTOR_ID,
      outcome: 'success',
    });
    expect(events[3]).toMatchObject({
      event_type: 'business.state',
      entity_type: 'product',
      entity_id: RESOURCE_ID,
    });
    expect(events[2]).toMatchObject({
      event_type: 'admin.mutation',
      entity_type: 'category',
      entity_id: RESOURCE_ID,
    });
    expect(events[4]).toMatchObject({
      event_type: 'admin.export',
      entity_type: 'admin_report',
    });
  });

  it('excludes public catalog reads and failed non-authentication mutations', async () => {
    const recordAuditEventUseCase = { execute: vi.fn().mockResolvedValue(null) };
    const app = createTestApp(recordAuditEventUseCase);

    await request(app).get('/v1/products').expect(200);
    await request(app).patch('/v1/profiles/me').send({ fail: true }).expect(500);
    expect(recordAuditEventUseCase.execute).not.toHaveBeenCalled();
  });
});
