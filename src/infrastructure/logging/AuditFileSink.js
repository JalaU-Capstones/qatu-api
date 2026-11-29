/* eslint-disable security/detect-non-literal-fs-filename */
import fs from 'node:fs';
import path from 'node:path';
import { IAuditFileSink } from '../../application/ports/IAuditFileSink.js';
import { sanitizeAuditData } from '../../domain/utils/auditSanitizer.js';
import { logger as defaultLogger } from './logger.js';

const DEFAULT_MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const DEFAULT_MAX_FILES = 5;
const FILE_MODE = 0o600; // Owner read/write only
const DIR_MODE = 0o700;

export class AuditFileSink extends IAuditFileSink {
  /**
   * @param {Object} [options]
   * @param {string} [options.filePath]
   * @param {number} [options.maxSizeBytes]
   * @param {number} [options.maxFiles]
   * @param {Object} [options.logger]
   */
  constructor({
    filePath = process.env.AUDIT_LOG_PATH || 'logs/audit.jsonl',
    maxSizeBytes = DEFAULT_MAX_SIZE_BYTES,
    maxFiles = DEFAULT_MAX_FILES,
    logger = defaultLogger,
  } = {}) {
    super();
    this.filePath = path.resolve(filePath);
    this.maxSizeBytes = maxSizeBytes;
    this.maxFiles = maxFiles;
    this.logger = logger;
  }

  /**
   * Formats an AuditEvent into a structured JSON Lines record.
   *
   * @param {import('../../domain/entities/AuditEvent.js').AuditEvent} auditEvent
   * @returns {string}
   */
  formatEntry(auditEvent) {
    const createdAtDate =
      auditEvent.created_at instanceof Date
        ? auditEvent.created_at
        : new Date(auditEvent.created_at);

    const record = {
      event_id: auditEvent.id ?? null,
      timestamp: createdAtDate.toISOString(),
      actor_id: auditEvent.actor_id ?? null,
      event_type: auditEvent.event_type ?? null,
      action: auditEvent.action,
      entity_type: auditEvent.entity_type,
      entity_id: auditEvent.entity_id ?? null,
      outcome: auditEvent.outcome ?? null,
      request_id: auditEvent.request_id ?? null,
      changes: sanitizeAuditData(auditEvent.changes ?? {}),
    };

    return `${JSON.stringify(record)}\n`;
  }

  /**
   * Rotates log files if the current file exceeds maxSizeBytes.
   *
   * @private
   */
  async _rotateIfNeeded(incomingBytes) {
    if (!fs.existsSync(this.filePath)) {
      return;
    }

    const stats = await fs.promises.stat(this.filePath);
    if (stats.size + incomingBytes <= this.maxSizeBytes) {
      return;
    }

    const dir = path.dirname(this.filePath);
    const ext = path.extname(this.filePath);
    const baseName = path.basename(this.filePath, ext);

    // Oldest rotated file: delete if exceeds maxFiles
    const oldestFile = path.join(dir, `${baseName}.${this.maxFiles - 1}${ext}`);
    if (fs.existsSync(oldestFile)) {
      try {
        await fs.promises.unlink(oldestFile);
      } catch (err) {
        this.logger.warn(
          { err, file: oldestFile },
          'Failed to remove oldest rotated audit log file'
        );
      }
    }

    // Shift previous rotated files: e.g. baseName.3 -> baseName.4
    for (let i = this.maxFiles - 2; i >= 1; i--) {
      const current = path.join(dir, `${baseName}.${i}${ext}`);
      const next = path.join(dir, `${baseName}.${i + 1}${ext}`);
      if (fs.existsSync(current)) {
        await fs.promises.rename(current, next);
      }
    }

    // Rotate current file to baseName.1
    const firstRotated = path.join(dir, `${baseName}.1${ext}`);
    await fs.promises.rename(this.filePath, firstRotated);
  }

  /**
   * Appends the sanitized JSON line to the structured file stream with file permissions and rotation.
   *
   * @param {import('../../domain/entities/AuditEvent.js').AuditEvent} auditEvent
   * @returns {Promise<void>}
   */
  async write(auditEvent) {
    try {
      const line = this.formatEntry(auditEvent);
      const lineBytes = Buffer.byteLength(line, 'utf8');

      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        await fs.promises.mkdir(dir, { recursive: true, mode: DIR_MODE });
      }

      await this._rotateIfNeeded(lineBytes);

      await fs.promises.appendFile(this.filePath, line, {
        encoding: 'utf8',
        mode: FILE_MODE,
        flag: 'a',
      });

      // Ensure permissions remain restrictive even if file already existed with different umask
      try {
        await fs.promises.chmod(this.filePath, FILE_MODE);
      } catch {
        // Ignored if file system doesn't support chmod (e.g. Windows)
      }
    } catch (error) {
      this.logger.error(
        {
          err: error,
          filePath: this.filePath,
          eventId: auditEvent?.id,
        },
        'Audit file sink failed to write event'
      );
    }
  }
}
