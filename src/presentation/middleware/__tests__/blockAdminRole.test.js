import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blockAdminRole } from '../blockAdminRole.js';

describe('blockAdminRole middleware', () => {
  let req;
  let next;

  beforeEach(() => {
    req = { user: { id: 'u-1' } };
    next = vi.fn();
  });

  it('allows authenticated non-admin users (e.g. buyer or seller)', async () => {
    const profileRepository = { getRoleNames: vi.fn().mockResolvedValue(['buyer', 'seller']) };

    await blockAdminRole({ profileRepository })(req, {}, next);

    expect(profileRepository.getRoleNames).toHaveBeenCalledWith('u-1');
    expect(req.user.roles).toEqual(['buyer', 'seller']);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects authenticated admin users with 403 FORBIDDEN', async () => {
    const profileRepository = { getRoleNames: vi.fn().mockResolvedValue(['admin']) };

    await blockAdminRole({ profileRepository })(req, {}, next);

    expect(next).toHaveBeenCalledOnce();
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('Administrators cannot perform this action');
    expect(err.code).toBe('FORBIDDEN');
    expect(err.statusCode).toBe(403);
  });

  it('rejects users with multiple roles including admin with 403 FORBIDDEN', async () => {
    const profileRepository = { getRoleNames: vi.fn().mockResolvedValue(['seller', 'admin']) };

    await blockAdminRole({ profileRepository })(req, {}, next);

    expect(next).toHaveBeenCalledOnce();
    const err = next.mock.calls[0][0];
    expect(err.code).toBe('FORBIDDEN');
    expect(err.statusCode).toBe(403);
  });

  it('supports custom forbidden error message', async () => {
    const profileRepository = { getRoleNames: vi.fn().mockResolvedValue(['admin']) };

    await blockAdminRole({
      profileRepository,
      message: 'Administrators cannot perform cart operations',
    })(req, {}, next);

    expect(next).toHaveBeenCalledOnce();
    const err = next.mock.calls[0][0];
    expect(err.message).toBe('Administrators cannot perform cart operations');
    expect(err.code).toBe('FORBIDDEN');
    expect(err.statusCode).toBe(403);
  });

  it('reuses existing req.user.roles when already populated', async () => {
    req.user.roles = ['buyer'];
    const profileRepository = { getRoleNames: vi.fn() };

    await blockAdminRole({ profileRepository })(req, {}, next);

    expect(profileRepository.getRoleNames).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects unauthenticated users with 401 UNAUTHORIZED', async () => {
    const profileRepository = { getRoleNames: vi.fn() };
    req.user = {};

    await blockAdminRole({ profileRepository })(req, {}, next);

    expect(profileRepository.getRoleNames).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
    const err = next.mock.calls[0][0];
    expect(err.message).toBe('Authentication required');
    expect(err.code).toBe('UNAUTHORIZED');
    expect(err.statusCode).toBe(401);
  });

  it('forwards repository errors to next', async () => {
    const error = new Error('db failure');
    const profileRepository = { getRoleNames: vi.fn().mockRejectedValue(error) };

    await blockAdminRole({ profileRepository })(req, {}, next);

    expect(next).toHaveBeenCalledWith(error);
  });

  it('uses default ProfileRepository when none is provided', () => {
    const middleware = blockAdminRole();
    expect(typeof middleware).toBe('function');
  });
});
