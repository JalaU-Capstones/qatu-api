import { describe, expect, it, vi } from 'vitest';
import {
  PASSWORD_RECOVERY_GENERIC_MESSAGE,
  RequestPasswordRecoveryUseCase,
} from '../RequestPasswordRecoveryUseCase.js';

describe('RequestPasswordRecoveryUseCase', () => {
  it('throws when authService is missing', () => {
    expect(() => new RequestPasswordRecoveryUseCase({})).toThrow('authService is required');
  });

  it('normalizes the email and returns the generic message', async () => {
    const authService = { requestPasswordRecovery: vi.fn().mockResolvedValue({ success: true }) };
    const useCase = new RequestPasswordRecoveryUseCase({ authService });

    const result = await useCase.execute({ email: '  Buyer@Example.com ' });

    expect(authService.requestPasswordRecovery).toHaveBeenCalledWith('buyer@example.com');
    expect(result).toEqual({
      message: PASSWORD_RECOVERY_GENERIC_MESSAGE,
      delivered: true,
    });
  });

  it('rejects a malformed email before calling the provider', async () => {
    const authService = { requestPasswordRecovery: vi.fn() };
    const useCase = new RequestPasswordRecoveryUseCase({ authService });

    await expect(useCase.execute({ email: 'not-an-email' })).rejects.toThrow(
      'Invalid email format'
    );
    expect(authService.requestPasswordRecovery).not.toHaveBeenCalled();
  });

  it('swallows provider failures to preserve anti-enumeration behaviour', async () => {
    const authService = {
      requestPasswordRecovery: vi.fn().mockRejectedValue(new Error('provider exploded')),
    };
    const useCase = new RequestPasswordRecoveryUseCase({ authService });

    const result = await useCase.execute({ email: 'buyer@example.com' });

    expect(result).toEqual({
      message: PASSWORD_RECOVERY_GENERIC_MESSAGE,
      delivered: false,
    });
  });
});
