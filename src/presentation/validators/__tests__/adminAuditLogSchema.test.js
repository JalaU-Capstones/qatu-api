import { describe, expect, it } from 'vitest';
import { adminAuditLogQuerySchema } from '../adminAuditLogSchema.js';

describe('adminAuditLogQuerySchema', () => {
  const VALID_ACTOR_ID = '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6';
  const VALID_ENTITY_ID = '9449d950-d514-44da-a50f-132da5160001';

  it('validates a complete valid query with default pagination', () => {
    const input = {
      actor_id: VALID_ACTOR_ID,
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: VALID_ENTITY_ID,
      from: '2026-11-29T10:00:00.000Z',
      to: '2026-11-29T18:00:00.000Z',
    };

    const { error, value } = adminAuditLogQuerySchema.validate(input);
    expect(error).toBeUndefined();
    expect(value.page).toBe(1);
    expect(value.per_page).toBe(20);
    expect(value.actor_id).toBe(VALID_ACTOR_ID);
  });

  it('fails if actor_id or entity_id is not a valid UUID', () => {
    const { error: actorErr } = adminAuditLogQuerySchema.validate({ actor_id: 'invalid-uuid' });
    expect(actorErr).toBeDefined();
    expect(actorErr.details[0].message).toContain('actor_id must be a valid UUID');

    const { error: entityErr } = adminAuditLogQuerySchema.validate({ entity_id: 'invalid-uuid' });
    expect(entityErr).toBeDefined();
    expect(entityErr.details[0].message).toContain('entity_id must be a valid UUID');
  });

  it('fails if event_type or action is not allowlisted', () => {
    const { error: eventErr } = adminAuditLogQuerySchema.validate({
      event_type: 'invalid.event.type',
    });
    expect(eventErr).toBeDefined();
    expect(eventErr.details[0].message).toContain('event_type must be one of:');

    const { error: actionErr } = adminAuditLogQuerySchema.validate({
      action: 'invalid.action',
    });
    expect(actionErr).toBeDefined();
    expect(actionErr.details[0].message).toContain('action must be one of:');
  });

  it('fails if from or to is not a valid RFC 3339 date-time with Z or UTC offset', () => {
    const { error: noOffsetErr } = adminAuditLogQuerySchema.validate({
      from: '2026-11-29T18:35:12', // missing Z or offset
    });
    expect(noOffsetErr).toBeDefined();

    const { error: notDateErr } = adminAuditLogQuerySchema.validate({
      from: '2026-11-29', // plain date without time
    });
    expect(notDateErr).toBeDefined();

    // Valid with offset
    const { error: validOffset } = adminAuditLogQuerySchema.validate({
      from: '2026-11-29T18:35:12-05:00',
    });
    expect(validOffset).toBeUndefined();
  });

  it('fails when from is greater than or equal to to', () => {
    const { error: equalErr } = adminAuditLogQuerySchema.validate({
      from: '2026-11-29T18:00:00Z',
      to: '2026-11-29T18:00:00Z',
    });
    expect(equalErr).toBeDefined();
    expect(equalErr.details[0].path).toEqual(['from']);
    expect(equalErr.details[0].message).toBe('from must be earlier than to');

    const { error: greaterErr } = adminAuditLogQuerySchema.validate({
      from: '2026-11-29T19:00:00Z',
      to: '2026-11-29T18:00:00Z',
    });
    expect(greaterErr).toBeDefined();
    expect(greaterErr.details[0].path).toEqual(['from']);
    expect(greaterErr.details[0].message).toBe('from must be earlier than to');
  });

  it('fails when page < 1 or per_page not between 1 and 100', () => {
    const { error: pageErr } = adminAuditLogQuerySchema.validate({ page: 0 });
    expect(pageErr).toBeDefined();

    const { error: perPageErrLow } = adminAuditLogQuerySchema.validate({ per_page: 0 });
    expect(perPageErrLow).toBeDefined();

    const { error: perPageErrHigh } = adminAuditLogQuerySchema.validate({ per_page: 101 });
    expect(perPageErrHigh).toBeDefined();
  });
});
