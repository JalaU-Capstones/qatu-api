import { describe, expect, it, vi } from 'vitest';
import { assertNotAdmin } from '../assertNotAdmin.js';

describe('assertNotAdmin utility', () => {
  it('does nothing when profileRepository is not provided', async () => {
    await expect(assertNotAdmin(undefined, 'user-1')).resolves.toBeUndefined();
  });

  it('does nothing when userId is not provided', async () => {
    const profileRepository = { getRoleNames: vi.fn() };
    await expect(assertNotAdmin(profileRepository, null)).resolves.toBeUndefined();
    expect(profileRepository.getRoleNames).not.toHaveBeenCalled();
  });

  it('allows non-admin user when getRoleNames returns non-admin roles', async () => {
    const profileRepository = {
      getRoleNames: vi.fn().mockResolvedValue(['buyer', 'seller']),
    };

    await expect(assertNotAdmin(profileRepository, 'user-1')).resolves.toBeUndefined();
    expect(profileRepository.getRoleNames).toHaveBeenCalledWith('user-1');
  });

  it('allows non-admin user when findById returns non-admin roles', async () => {
    const profileRepository = {
      findById: vi.fn().mockResolvedValue({ roles: [{ name: 'buyer' }] }),
    };

    await expect(assertNotAdmin(profileRepository, 'user-1')).resolves.toBeUndefined();
    expect(profileRepository.findById).toHaveBeenCalledWith('user-1');
  });

  it('throws 403 FORBIDDEN when user has admin role via getRoleNames', async () => {
    const profileRepository = {
      getRoleNames: vi.fn().mockResolvedValue(['admin']),
    };

    await expect(assertNotAdmin(profileRepository, 'user-admin')).rejects.toMatchObject({
      message: 'Administrators cannot perform this action',
      code: 'FORBIDDEN',
      statusCode: 403,
    });
  });

  it('throws 403 FORBIDDEN with custom message when user has admin role via findById', async () => {
    const profileRepository = {
      findById: vi.fn().mockResolvedValue({ roles: [{ name: 'admin' }, { name: 'seller' }] }),
    };

    await expect(
      assertNotAdmin(profileRepository, 'user-admin', 'Custom admin forbidden')
    ).rejects.toMatchObject({
      message: 'Custom admin forbidden',
      code: 'FORBIDDEN',
      statusCode: 403,
    });
  });
});
