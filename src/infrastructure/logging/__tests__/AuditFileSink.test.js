/* eslint-disable security/detect-non-literal-fs-filename */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditEvent } from '../../../domain/entities/AuditEvent.js';
import { AuditFileSink } from '../AuditFileSink.js';

describe('AuditFileSink', () => {
  let tempDir;
  let logFile;

  beforeEach(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'audit-sink-test-'));
    logFile = path.join(tempDir, 'test-audit.jsonl');
  });

  afterEach(async () => {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  });

  it('writes structured sanitized JSONL to file with restrictive permissions', async () => {
    const sink = new AuditFileSink({ filePath: logFile });

    const event = new AuditEvent({
      id: 77,
      actor_id: '7f4f04ef-4e31-4c63-8ac0-0cd28d7902b6',
      event_type: 'business.state',
      action: 'order.status.changed',
      entity_type: 'order',
      entity_id: '9449d950-d514-44da-a50f-132da5160001',
      outcome: 'success',
      changes: {
        status: 'shipped',
        password: 'plainSecretPassword',
      },
      request_id: 'req-abc-123',
      created_at: new Date('2026-11-29T18:35:12.000Z'),
    });

    await sink.write(event);

    expect(fs.existsSync(logFile)).toBe(true);
    const content = await fs.promises.readFile(logFile, 'utf8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(1);

    const record = JSON.parse(lines[0]);
    expect(record.event_id).toBe(77);
    expect(record.action).toBe('order.status.changed');
    expect(record.event_type).toBe('business.state');
    expect(record.outcome).toBe('success');
    expect(record.changes.status).toBe('shipped');
    // Sanitized: password must be redacted
    expect(record.changes.password).toBe('[REDACTED]');
    expect(record.timestamp).toBe('2026-11-29T18:35:12.000Z');

    // Restrictive file permissions
    const stats = await fs.promises.stat(logFile);
    // 0o600 = 384 (owner read/write only)
    expect(stats.mode & 0o777).toBe(0o600);
  });

  it('rotates log files when exceeding maxSizeBytes and enforces maxFiles retention', async () => {
    // Set a tiny max size (120 bytes) to force rotation on each event
    const sink = new AuditFileSink({
      filePath: logFile,
      maxSizeBytes: 120,
      maxFiles: 3,
    });

    const createEvent = (id) =>
      new AuditEvent({
        id,
        action: 'order.status.changed',
        entity_type: 'order',
      });

    // Write 4 events
    await sink.write(createEvent(1));
    await sink.write(createEvent(2));
    await sink.write(createEvent(3));
    await sink.write(createEvent(4));

    // Files in directory should not exceed maxFiles (3)
    const files = await fs.promises.readdir(tempDir);
    expect(files.length).toBeLessThanOrEqual(3);
    expect(files).toContain('test-audit.jsonl');
    expect(files).toContain('test-audit.1.jsonl');
  });

  it('resiliently catches and logs file-system errors without throwing', async () => {
    const mockLogger = {
      error: vi.fn(),
      warn: vi.fn(),
    };

    // An invalid path like a directory path where a file is expected
    const sink = new AuditFileSink({
      filePath: tempDir, // writing directly to a directory path as file will fail
      logger: mockLogger,
    });

    const event = new AuditEvent({
      id: 99,
      action: 'order.status.changed',
      entity_type: 'order',
    });

    // Does not throw!
    await expect(sink.write(event)).resolves.toBeUndefined();
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: 99 }),
      'Audit file sink failed to write event'
    );
  });
});
