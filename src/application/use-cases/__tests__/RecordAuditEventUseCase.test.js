import { describe, expect, it, vi } from 'vitest';
import { AuditEvent } from '../../../domain/entities/AuditEvent.js';
import { RecordAuditEventUseCase } from '../RecordAuditEventUseCase.js';

describe('RecordAuditEventUseCase', () => {
  const VALID_ACTOR_ID = '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6';
  const VALID_ENTITY_ID = '9449d950-d514-44da-a50f-132da5160001';

  const createMockRepo = () => ({
    append: vi.fn(async (event) => {
      return new AuditEvent({
        ...event.toJSON(),
        id: 999,
      });
    }),
  });

  const createMockFileSink = () => ({
    write: vi.fn(async () => {}),
  });

  const createMockLogger = () => ({
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  });

  it('records an audit event to DB and file sink when not in transaction', async () => {
    const auditLogRepository = createMockRepo();
    const auditFileSink = createMockFileSink();
    const logger = createMockLogger();

    const useCase = new RecordAuditEventUseCase({
      auditLogRepository,
      auditFileSink,
      logger,
    });

    const result = await useCase.execute({
      actor_id: VALID_ACTOR_ID,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: VALID_ENTITY_ID,
      outcome: 'success',
      changes: { status: 'confirmed' },
    });

    expect(result).toBeInstanceOf(AuditEvent);
    expect(result.id).toBe(999);
    expect(auditLogRepository.append).toHaveBeenCalledTimes(1);
    expect(auditFileSink.write).toHaveBeenCalledTimes(1);
  });

  it('defers file sink write until transaction commits', async () => {
    const auditLogRepository = createMockRepo();
    const auditFileSink = createMockFileSink();
    const logger = createMockLogger();

    let commitCallback = null;
    const mockTransaction = {
      afterCommit: vi.fn((fn) => {
        commitCallback = fn;
      }),
    };

    const useCase = new RecordAuditEventUseCase({
      auditLogRepository,
      auditFileSink,
      logger,
    });

    const result = await useCase.execute(
      {
        actor_id: VALID_ACTOR_ID,
        event_type: 'business.state',
        action: 'order.status.changed',
        entity_type: 'order',
        entity_id: VALID_ENTITY_ID,
        outcome: 'success',
      },
      { transaction: mockTransaction }
    );

    expect(result.id).toBe(999);
    expect(auditLogRepository.append).toHaveBeenCalledWith(expect.any(AuditEvent), {
      transaction: mockTransaction,
    });
    expect(mockTransaction.afterCommit).toHaveBeenCalledTimes(1);
    // File sink not yet written before commit
    expect(auditFileSink.write).not.toHaveBeenCalled();

    // Trigger afterCommit
    await commitCallback();
    expect(auditFileSink.write).toHaveBeenCalledTimes(1);
  });

  it('propagates DB error so the caller can rollback the business transaction', async () => {
    const auditLogRepository = {
      append: vi.fn(async () => {
        throw new Error('Database connection failed');
      }),
    };
    const auditFileSink = createMockFileSink();
    const logger = createMockLogger();

    const useCase = new RecordAuditEventUseCase({
      auditLogRepository,
      auditFileSink,
      logger,
    });

    await expect(
      useCase.execute({
        actor_id: VALID_ACTOR_ID,
        event_type: 'business.state',
        action: 'order.status.changed',
        entity_type: 'order',
        entity_id: VALID_ENTITY_ID,
        outcome: 'success',
      })
    ).rejects.toThrow('Database connection failed');

    // File sink was never called
    expect(auditFileSink.write).not.toHaveBeenCalled();
  });

  it('reports file-sink failures without delaying or failing the operation', async () => {
    const auditLogRepository = createMockRepo();
    const auditFileSink = {
      write: vi.fn(async () => {
        throw new Error('Disk full / write error');
      }),
    };
    const logger = createMockLogger();

    const useCase = new RecordAuditEventUseCase({
      auditLogRepository,
      auditFileSink,
      logger,
    });

    const result = await useCase.execute({
      actor_id: VALID_ACTOR_ID,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: VALID_ENTITY_ID,
      outcome: 'success',
    });

    // Operation succeeded despite file sink failure
    expect(result).toBeInstanceOf(AuditEvent);
    expect(result.id).toBe(999);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalled());
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: 999 }),
      'Audit file sink write failed'
    );
  });

  it('ignores noise events and unapproved event types', async () => {
    const auditLogRepository = createMockRepo();
    const auditFileSink = createMockFileSink();
    const logger = createMockLogger();

    const useCase = new RecordAuditEventUseCase({
      auditLogRepository,
      auditFileSink,
      logger,
    });

    // Noise event (health check)
    const noiseResult = await useCase.execute({
      action: 'health.check',
    });
    expect(noiseResult).toBeNull();
    expect(auditLogRepository.append).not.toHaveBeenCalled();

    // Unapproved event type
    const unapprovedResult = await useCase.execute({
      event_type: 'random.category',
      action: 'random.action',
      entity_type: 'thing',
    });
    expect(unapprovedResult).toBeNull();
    expect(auditLogRepository.append).not.toHaveBeenCalled();
  });
});
