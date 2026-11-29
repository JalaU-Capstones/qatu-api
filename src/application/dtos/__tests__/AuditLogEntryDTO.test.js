import { describe, expect, it } from 'vitest';
import { AuditEvent } from '../../../domain/entities/AuditEvent.js';
import { AuditLogEntryDTO } from '../AuditLogEntryDTO.js';

describe('AuditLogEntryDTO', () => {
  it('maps an AuditEvent to a sanitized response DTO', () => {
    const event = new AuditEvent({
      id: 42,
      actor_id: '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6',
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: '9449d950-d514-44da-a50f-132da5160001',
      outcome: 'success',
      changes: { status: { from: 'pending', to: 'confirmed' } },
      request_id: 'req-secret-id',
      created_at: new Date('2026-11-29T18:35:12.000Z'),
    });

    const dto = AuditLogEntryDTO.fromEntity(event);

    expect(dto).toEqual({
      id: 42,
      actor_id: '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6',
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: '9449d950-d514-44da-a50f-132da5160001',
      outcome: 'success',
      changes: { status: { from: 'pending', to: 'confirmed' } },
      created_at: '2026-11-29T18:35:12.000Z',
    });

    // Sensitive sink-only metadata is NEVER returned
    expect(dto.request_id).toBeUndefined();
    expect(dto.ip_address).toBeUndefined();
    expect(dto.user_agent).toBeUndefined();
  });

  it('throws an error if instantiated without an AuditEvent', () => {
    expect(() => new AuditLogEntryDTO(null)).toThrow('AuditEvent is required');
  });
});
