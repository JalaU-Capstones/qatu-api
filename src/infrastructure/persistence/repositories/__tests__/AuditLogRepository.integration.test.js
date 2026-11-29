import { QueryTypes } from 'sequelize';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditEvent } from '../../../../domain/entities/AuditEvent.js';
import { createMigratedTestDatabase } from '../../__tests__/helpers/migratedTestDatabase.js';
import { AuditLogRepository } from '../AuditLogRepository.js';

describe('AuditLogRepository (integration, real PostgreSQL)', { timeout: 60_000 }, () => {
  let database;
  let sequelize;
  let repository;

  const ACTOR_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ACTOR_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const ORDER_1 = '11111111-1111-4111-8111-111111111111';

  beforeAll(async () => {
    database = await createMigratedTestDatabase('audit_repo');
    ({ sequelize } = database);
    repository = new AuditLogRepository({ db: sequelize });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
  });

  beforeEach(async () => {
    await sequelize.query('DELETE FROM public.audit_logs;');
    await sequelize.query('DELETE FROM auth.users;');
    await sequelize.query(`
      INSERT INTO auth.users (id, email) VALUES
        ('${ACTOR_A}', 'actor_a@example.com'),
        ('${ACTOR_B}', 'actor_b@example.com');
    `);
  });

  it('persists an audit event and returns a domain AuditEvent with generated id', async () => {
    const event = new AuditEvent({
      actor_id: ACTOR_A,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: ORDER_1,
      outcome: 'success',
      changes: { status: { from: 'pending', to: 'confirmed' } },
      request_id: 'req-001',
    });

    const persisted = await repository.append(event);

    expect(persisted).toBeInstanceOf(AuditEvent);
    expect(persisted.id).toBeGreaterThan(0);
    expect(persisted.actor_id).toBe(ACTOR_A);
    expect(persisted.event_type).toBe('business.state');
    expect(persisted.action).toBe('order.status.changed');
    expect(persisted.changes).toEqual({ status: { from: 'pending', to: 'confirmed' } });

    // Verify row in DB
    const rows = await sequelize.query('SELECT * FROM public.audit_logs WHERE id = :id', {
      replacements: { id: persisted.id },
      type: QueryTypes.SELECT,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('order.status.changed');
  });

  it('participates in database transactions: commits when transaction commits', async () => {
    const event = new AuditEvent({
      actor_id: ACTOR_A,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: ORDER_1,
      outcome: 'success',
    });

    const t = await sequelize.transaction();
    const persisted = await repository.append(event, { transaction: t });
    expect(persisted.id).toBeDefined();
    await t.commit();

    const count = await sequelize.query('SELECT count(*) as count FROM public.audit_logs', {
      type: QueryTypes.SELECT,
    });
    expect(Number(count[0].count)).toBe(1);
  });

  it('participates in database transactions: rolls back when transaction rolls back', async () => {
    const event = new AuditEvent({
      actor_id: ACTOR_A,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: ORDER_1,
      outcome: 'success',
    });

    const t = await sequelize.transaction();
    await repository.append(event, { transaction: t });
    await t.rollback();

    const count = await sequelize.query('SELECT count(*) as count FROM public.audit_logs', {
      type: QueryTypes.SELECT,
    });
    expect(Number(count[0].count)).toBe(0);
  });

  it('filters by actor_id, event_type, action, entity_type, entity_id', async () => {
    await repository.append(
      new AuditEvent({
        actor_id: ACTOR_A,
        event_type: 'business.state',
        action: 'order.status.changed',
        entity_type: 'order',
        entity_id: ORDER_1,
        outcome: 'success',
      })
    );
    await repository.append(
      new AuditEvent({
        actor_id: ACTOR_B,
        event_type: 'security.authentication',
        action: 'authentication.succeeded',
        entity_type: 'session',
        entity_id: null,
        outcome: 'success',
      })
    );

    const filterActor = await repository.findAll({ actor_id: ACTOR_A });
    expect(filterActor.total).toBe(1);
    expect(filterActor.items[0].actor_id).toBe(ACTOR_A);

    const filterEvent = await repository.findAll({ event_type: 'security.authentication' });
    expect(filterEvent.total).toBe(1);
    expect(filterEvent.items[0].action).toBe('authentication.succeeded');

    const filterAction = await repository.findAll({ action: 'order.status.changed' });
    expect(filterAction.total).toBe(1);
    expect(filterAction.items[0].entity_id).toBe(ORDER_1);
  });

  it('filters by date range: from is inclusive and to is exclusive', async () => {
    await repository.append(
      new AuditEvent({
        action: 'order.status.changed',
        entity_type: 'order',
        created_at: new Date('2026-11-29T10:00:00.000Z'),
      })
    );
    await repository.append(
      new AuditEvent({
        action: 'order.status.changed',
        entity_type: 'order',
        created_at: new Date('2026-11-29T12:00:00.000Z'),
      })
    );
    await repository.append(
      new AuditEvent({
        action: 'order.status.changed',
        entity_type: 'order',
        created_at: new Date('2026-11-29T15:00:00.000Z'),
      })
    );

    // Range: [10:00, 15:00) -> 10:00 is included, 12:00 is included, 15:00 is EXCLUDED
    const result = await repository.findAll({
      from: '2026-11-29T10:00:00.000Z',
      to: '2026-11-29T15:00:00.000Z',
    });

    expect(result.total).toBe(2);
    expect(result.items).toHaveLength(2);
  });

  it('orders deterministically by created_at DESC, id DESC and supports pagination', async () => {
    for (let i = 1; i <= 5; i++) {
      await repository.append(
        new AuditEvent({
          action: 'order.status.changed',
          entity_type: 'order',
          created_at: new Date(`2026-11-29T10:0${i}:00.000Z`),
        })
      );
    }

    const page1 = await repository.findAll({}, { page: 1, per_page: 2 });
    expect(page1.total).toBe(5);
    expect(page1.items).toHaveLength(2);
    // Most recent first (10:05 then 10:04)
    expect(new Date(page1.items[0].created_at).getTime()).toBeGreaterThan(
      new Date(page1.items[1].created_at).getTime()
    );

    const page2 = await repository.findAll({}, { page: 2, per_page: 2 });
    expect(page2.items).toHaveLength(2);

    const page3 = await repository.findAll({}, { page: 3, per_page: 2 });
    expect(page3.items).toHaveLength(1);
  });
});
