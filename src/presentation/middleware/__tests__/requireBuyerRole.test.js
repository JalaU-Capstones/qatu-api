import { describe, expect, it, vi } from 'vitest';
import { requireBuyerRole } from '../requireBuyerRole.js';

const USER_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

describe('requireBuyerRole middleware', () => {
  it('allows an account whose only role is buyer', async () => {
    const req = { user: { id: USER_ID } };
    const next = vi.fn();
    const profileRepository = { getRoleNames: vi.fn().mockResolvedValue(['buyer']) };

    await requireBuyerRole({ profileRepository })(req, {}, next);

    expect(req.user.roles).toEqual(['buyer']);
    expect(next).toHaveBeenCalledWith();
  });

  it.each([['seller'], ['admin'], ['buyer', 'seller'], ['buyer', 'admin']])(
    'rejects role set %j',
    async (...roles) => {
      const req = { user: { id: USER_ID } };
      const next = vi.fn();
      const profileRepository = { getRoleNames: vi.fn().mockResolvedValue(roles) };

      await requireBuyerRole({ profileRepository })(req, {}, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 403, code: 'FORBIDDEN' })
      );
    }
  );
});
