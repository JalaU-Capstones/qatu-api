import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_OUTCOMES } from '../../../domain/constants/auditLogEvents.js';
import { AuthController } from '../AuthController.js';

function fakeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    cookie: vi.fn().mockReturnThis(),
    clearCookie: vi.fn().mockReturnThis(),
  };
}

describe('AuthController password recovery', () => {
  let requestPasswordRecoveryUseCase;
  let exchangeRecoveryTokenUseCase;
  let resetPasswordUseCase;
  let recordAuditEventUseCase;
  let controller;
  let req;
  let res;
  let next;

  beforeEach(() => {
    requestPasswordRecoveryUseCase = { execute: vi.fn() };
    exchangeRecoveryTokenUseCase = { execute: vi.fn() };
    resetPasswordUseCase = { execute: vi.fn() };
    recordAuditEventUseCase = { execute: vi.fn().mockResolvedValue(null) };

    controller = new AuthController({
      registerBuyerUseCase: { execute: vi.fn() },
      requestPasswordRecoveryUseCase,
      exchangeRecoveryTokenUseCase,
      resetPasswordUseCase,
      recordAuditEventUseCase,
    });

    req = { headers: {}, cookies: {}, body: {}, validatedBody: {} };
    res = fakeRes();
    next = vi.fn();
  });

  describe('forgotPassword', () => {
    it('always responds 200 with the generic message and audits the request', async () => {
      requestPasswordRecoveryUseCase.execute.mockResolvedValue({
        message: 'generic-message',
        delivered: true,
      });
      req.validatedBody = { email: 'buyer@example.com' };

      await controller.forgotPassword(req, res, next);

      expect(requestPasswordRecoveryUseCase.execute).toHaveBeenCalledWith({
        email: 'buyer@example.com',
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        data: { message: 'generic-message' },
        meta: { timestamp: expect.any(String) },
      });
      expect(recordAuditEventUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
          outcome: AUDIT_OUTCOMES.SUCCESS,
          actor_id: null,
          entity_type: 'user',
          changes: { method: 'POST' },
        })
      );
      expect(JSON.stringify(recordAuditEventUseCase.execute.mock.calls)).not.toContain(
        'buyer@example.com'
      );
    });

    it('still responds 200 when the provider failed, but audits a failure', async () => {
      requestPasswordRecoveryUseCase.execute.mockResolvedValue({
        message: 'generic-message',
        delivered: false,
      });

      await controller.forgotPassword(req, res, next);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(recordAuditEventUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: AUDIT_OUTCOMES.FAILURE })
      );
    });

    it('delegates unexpected errors to the error handler', async () => {
      const error = new Error('boom');
      requestPasswordRecoveryUseCase.execute.mockRejectedValue(error);

      await controller.forgotPassword(req, res, next);

      expect(next).toHaveBeenCalledWith(error);
    });

    it('throws a configuration error when the use case is not wired', async () => {
      const unconfigured = new AuthController({ registerBuyerUseCase: { execute: vi.fn() } });

      await unconfigured.forgotPassword(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'requestPasswordRecoveryUseCase is not configured' })
      );
    });
  });

  describe('exchangeRecovery', () => {
    it('sets the four cookies and reports a recovery session', async () => {
      exchangeRecoveryTokenUseCase.execute.mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
        user: { id: 'user-1', email: 'buyer@example.com' },
      });
      req.validatedBody = { token_hash: 'unit-test-token-hash', type: 'recovery' };

      await controller.exchangeRecovery(req, res, next);

      expect(exchangeRecoveryTokenUseCase.execute).toHaveBeenCalledWith({
        tokenHash: 'unit-test-token-hash',
        type: 'recovery',
      });
      expect(res.cookie).toHaveBeenCalledTimes(4);
      expect(res.cookie.mock.calls.map((call) => call[0])).toEqual([
        'access_token',
        'refresh_token',
        'csrf_token',
        'recovery_mode',
      ]);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        data: { recovery: true },
        meta: { timestamp: expect.any(String) },
      });
    });

    it('forwards invalid token errors without setting cookies', async () => {
      const error = Object.assign(new Error('Invalid or expired recovery token'), {
        code: 'INVALID_OR_EXPIRED_RECOVERY_TOKEN',
        statusCode: 401,
      });
      exchangeRecoveryTokenUseCase.execute.mockRejectedValue(error);

      await controller.exchangeRecovery(req, res, next);

      expect(next).toHaveBeenCalledWith(error);
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it('throws a configuration error when the use case is not wired', async () => {
      const unconfigured = new AuthController({ registerBuyerUseCase: { execute: vi.fn() } });

      await unconfigured.exchangeRecovery(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'exchangeRecoveryTokenUseCase is not configured' })
      );
    });
  });

  describe('resetPassword', () => {
    it('updates the password, clears all cookies and audits completion', async () => {
      resetPasswordUseCase.execute.mockResolvedValue({ success: true });
      req.user = { id: 'user-1', email: 'buyer@example.com' };
      req.validatedBody = {
        new_password: 'NewStrongPassword456!',
        confirm_password: 'NewStrongPassword456!',
      };

      await controller.resetPassword(req, res, next);

      expect(resetPasswordUseCase.execute).toHaveBeenCalledWith({
        userId: 'user-1',
        newPassword: 'NewStrongPassword456!',
        confirmPassword: 'NewStrongPassword456!',
      });
      expect(res.clearCookie).toHaveBeenCalledTimes(4);
      expect(res.clearCookie.mock.calls.map((call) => call[0])).toEqual([
        'access_token',
        'refresh_token',
        'csrf_token',
        'recovery_mode',
      ]);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(recordAuditEventUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
          actor_id: 'user-1',
          entity_id: 'user-1',
          outcome: AUDIT_OUTCOMES.SUCCESS,
        })
      );
      expect(JSON.stringify(recordAuditEventUseCase.execute.mock.calls)).not.toContain(
        'NewStrongPassword456!'
      );
      expect(JSON.stringify(recordAuditEventUseCase.execute.mock.calls)).not.toContain(
        'buyer@example.com'
      );
    });

    it('does not clear cookies when the update fails', async () => {
      const error = Object.assign(new Error('Password update failed'), { statusCode: 500 });
      resetPasswordUseCase.execute.mockRejectedValue(error);
      req.user = { id: 'user-1' };

      await controller.resetPassword(req, res, next);

      expect(next).toHaveBeenCalledWith(error);
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('throws a configuration error when the use case is not wired', async () => {
      const unconfigured = new AuthController({ registerBuyerUseCase: { execute: vi.fn() } });

      await unconfigured.resetPassword(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'resetPasswordUseCase is not configured' })
      );
    });
  });
});
