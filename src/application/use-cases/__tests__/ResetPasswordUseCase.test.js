import { describe, expect, it, vi } from 'vitest';
import { Password } from '../../../domain/value-objects/Password.js';
import { ResetPasswordUseCase } from '../ResetPasswordUseCase.js';

describe('ResetPasswordUseCase', () => {
  it('throws when authService is missing', () => {
    expect(() => new ResetPasswordUseCase({})).toThrow('authService is required');
  });

  it('requires an authenticated recovery user', async () => {
    const useCase = new ResetPasswordUseCase({ authService: { updateUserPassword: vi.fn() } });

    await expect(
      useCase.execute({
        newPassword: 'NewStrongPassword456!',
        confirmPassword: 'NewStrongPassword456!',
      })
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 });
  });

  it('rejects mismatched confirmation', async () => {
    const authService = { updateUserPassword: vi.fn() };
    const useCase = new ResetPasswordUseCase({ authService });

    await expect(
      useCase.execute({
        userId: 'user-1',
        newPassword: 'NewStrongPassword456!',
        confirmPassword: 'DifferentPassword456!',
      })
    ).rejects.toMatchObject({ code: 'PASSWORD_MISMATCH', statusCode: 400 });
    expect(authService.updateUserPassword).not.toHaveBeenCalled();
  });

  it('enforces the domain Password policy as defense in depth', async () => {
    const authService = { updateUserPassword: vi.fn() };
    const useCase = new ResetPasswordUseCase({ authService });

    await expect(
      useCase.execute({
        userId: 'user-1',
        newPassword: 'weak',
        confirmPassword: 'weak',
      })
    ).rejects.toThrow(Password.REQUIREMENTS_MESSAGE);
    expect(authService.updateUserPassword).not.toHaveBeenCalled();
  });

  it('updates the password and reports success', async () => {
    const authService = { updateUserPassword: vi.fn().mockResolvedValue({ success: true }) };
    const useCase = new ResetPasswordUseCase({ authService });

    const result = await useCase.execute({
      userId: 'user-1',
      newPassword: 'NewStrongPassword456!',
      confirmPassword: 'NewStrongPassword456!',
    });

    expect(authService.updateUserPassword).toHaveBeenCalledWith('user-1', 'NewStrongPassword456!');
    expect(result).toEqual({ success: true });
  });
});
