import { describe, expect, it, vi } from 'vitest';
import { ExchangeRecoveryTokenUseCase } from '../ExchangeRecoveryTokenUseCase.js';

describe('ExchangeRecoveryTokenUseCase', () => {
  it('throws when authService is missing', () => {
    expect(() => new ExchangeRecoveryTokenUseCase({})).toThrow('authService is required');
  });

  it('delegates verification with the default recovery type', async () => {
    const session = {
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
      user: { id: 'user-1', email: 'buyer@example.com' },
    };
    const authService = { verifyRecoveryToken: vi.fn().mockResolvedValue(session) };
    const useCase = new ExchangeRecoveryTokenUseCase({ authService });

    const result = await useCase.execute({ tokenHash: 'unit-test-token-hash' });

    expect(authService.verifyRecoveryToken).toHaveBeenCalledWith({
      tokenHash: 'unit-test-token-hash',
      type: 'recovery',
    });
    expect(result).toBe(session);
  });

  it('rejects a missing token_hash with 401 INVALID_OR_EXPIRED_RECOVERY_TOKEN', async () => {
    const authService = { verifyRecoveryToken: vi.fn() };
    const useCase = new ExchangeRecoveryTokenUseCase({ authService });

    await expect(useCase.execute({})).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_RECOVERY_TOKEN',
      statusCode: 401,
    });
    expect(authService.verifyRecoveryToken).not.toHaveBeenCalled();
  });

  it('propagates provider verification failures', async () => {
    const providerError = Object.assign(new Error('Invalid or expired recovery token'), {
      code: 'INVALID_OR_EXPIRED_RECOVERY_TOKEN',
      statusCode: 401,
    });
    const authService = { verifyRecoveryToken: vi.fn().mockRejectedValue(providerError) };
    const useCase = new ExchangeRecoveryTokenUseCase({ authService });

    await expect(useCase.execute({ tokenHash: 'some-token-hash' })).rejects.toBe(providerError);
  });
});
