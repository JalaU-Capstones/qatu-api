import { describe, expect, it, vi } from 'vitest';
import { AdminAuditLogController } from '../AdminAuditLogController.js';

describe('AdminAuditLogController', () => {
  it('throws on construction if listAuditLogsUseCase is missing', () => {
    expect(() => new AdminAuditLogController()).toThrow('listAuditLogsUseCase is required');
  });

  it('calls listAuditLogsUseCase with validatedQuery and returns 200', async () => {
    const mockUseCase = {
      execute: vi.fn(async () => ({
        data: [{ id: 1 }],
        meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
      })),
    };

    const controller = new AdminAuditLogController({ listAuditLogsUseCase: mockUseCase });

    const req = {
      validatedQuery: { page: 1, per_page: 20 },
    };
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const next = vi.fn();

    await controller.list(req, res, next);

    expect(mockUseCase.execute).toHaveBeenCalledWith({ page: 1, per_page: 20 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      data: [{ id: 1 }],
      meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('forwards error to next when useCase throws', async () => {
    const error = new Error('Database failure');
    const mockUseCase = {
      execute: vi.fn(async () => {
        throw error;
      }),
    };

    const controller = new AdminAuditLogController({ listAuditLogsUseCase: mockUseCase });

    const req = { validatedQuery: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    await controller.list(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});
