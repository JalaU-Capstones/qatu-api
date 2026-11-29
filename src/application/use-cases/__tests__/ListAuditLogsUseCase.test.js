import { describe, expect, it, vi } from 'vitest';
import { AuditEvent } from '../../../domain/entities/AuditEvent.js';
import { ListAuditLogsUseCase } from '../ListAuditLogsUseCase.js';

describe('ListAuditLogsUseCase', () => {
  const sampleEvent = new AuditEvent({
    id: 1,
    actor_id: '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6',
    event_type: 'business.state',
    action: 'order.status.changed',
    entity_type: 'order',
    entity_id: '9449d950-d514-44da-a50f-132da5160001',
    outcome: 'success',
    changes: { status: 'confirmed' },
    created_at: new Date('2026-11-29T12:00:00.000Z'),
  });

  it('queries repository with normalized pagination and returns envelope', async () => {
    const mockRepo = {
      findAll: vi.fn(async () => ({
        items: [sampleEvent],
        total: 1,
      })),
    };

    const useCase = new ListAuditLogsUseCase({ auditLogRepository: mockRepo });

    const result = await useCase.execute({
      page: '1',
      per_page: '20',
      action: 'order.status.changed',
    });

    expect(mockRepo.findAll).toHaveBeenCalledWith(
      { action: 'order.status.changed' },
      { page: 1, per_page: 20 }
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0].id).toBe(1);
    expect(result.meta).toEqual(
      expect.objectContaining({
        page: 1,
        per_page: 20,
        total: 1,
        total_pages: 1,
        timestamp: expect.any(String),
      })
    );
  });

  it('handles empty results and total_pages = 0', async () => {
    const mockRepo = {
      findAll: vi.fn(async () => ({
        items: [],
        total: 0,
      })),
    };

    const useCase = new ListAuditLogsUseCase({ auditLogRepository: mockRepo });
    const result = await useCase.execute({ page: 1, per_page: 20 });

    expect(result.data).toEqual([]);
    expect(result.meta.total).toBe(0);
    expect(result.meta.total_pages).toBe(0);
  });
});
