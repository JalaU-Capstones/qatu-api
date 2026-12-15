import { describe, expect, it } from 'vitest';
import { Password } from '../../../domain/value-objects/Password.js';
import { exchangeRecoverySchema } from '../exchangeRecoverySchema.js';
import { forgotPasswordSchema } from '../forgotPasswordSchema.js';
import { resetPasswordSchema } from '../resetPasswordSchema.js';

describe('forgotPasswordSchema', () => {
  it('accepts and normalizes a valid email', () => {
    const { error, value } = forgotPasswordSchema.validate({ email: '  Buyer@Example.com ' });

    expect(error).toBeUndefined();
    expect(value.email).toBe('buyer@example.com');
  });

  it('rejects a missing or malformed email', () => {
    expect(forgotPasswordSchema.validate({}).error).toBeDefined();
    expect(forgotPasswordSchema.validate({ email: 'not-an-email' }).error.details[0].message).toBe(
      'Invalid email format'
    );
  });

  it('strips unknown fields', () => {
    const { error, value } = forgotPasswordSchema.validate({
      email: 'buyer@example.com',
      admin: true,
    });

    expect(error).toBeUndefined();
    expect(value).toEqual({ email: 'buyer@example.com' });
  });
});

describe('exchangeRecoverySchema', () => {
  it('accepts a valid recovery credential', () => {
    const { error } = exchangeRecoverySchema.validate({
      token_hash: 'example-recovery-token-hash-value',
      type: 'recovery',
    });

    expect(error).toBeUndefined();
  });

  it('rejects a short token_hash', () => {
    const { error } = exchangeRecoverySchema.validate({
      token_hash: 'short',
      type: 'recovery',
    });

    expect(error).toBeDefined();
    expect(error.details[0].message).toBe('token_hash is invalid');
  });

  it('rejects a token_hash with unsupported characters', () => {
    const { error } = exchangeRecoverySchema.validate({
      token_hash: 'invalid token hash with spaces',
      type: 'recovery',
    });

    expect(error).toBeDefined();
    expect(error.details[0].path).toEqual(['token_hash']);
  });

  it('only accepts type=recovery', () => {
    const { error } = exchangeRecoverySchema.validate({
      token_hash: 'example-recovery-token-hash-value',
      type: 'signup',
    });

    expect(error).toBeDefined();
    expect(error.details[0].message).toBe("type must be 'recovery'");
  });

  it('requires both fields', () => {
    expect(exchangeRecoverySchema.validate({}).error).toBeDefined();
    expect(exchangeRecoverySchema.validate({ token_hash: 'a'.repeat(32) }).error).toBeDefined();
  });
});

describe('resetPasswordSchema', () => {
  it('accepts a strong password with matching confirmation', () => {
    const { error } = resetPasswordSchema.validate({
      new_password: 'NewStrongPassword456!',
      confirm_password: 'NewStrongPassword456!',
    });

    expect(error).toBeUndefined();
  });

  it('rejects passwords that violate the domain Password policy', () => {
    const { error } = resetPasswordSchema.validate({
      new_password: 'weakpassword',
      confirm_password: 'weakpassword',
    });

    expect(error).toBeDefined();
    expect(error.details[0].message).toBe(Password.REQUIREMENTS_MESSAGE);
  });

  it('rejects a mismatched confirmation', () => {
    const { error } = resetPasswordSchema.validate({
      new_password: 'NewStrongPassword456!',
      confirm_password: 'DifferentPassword456!',
    });

    expect(error).toBeDefined();
    expect(error.details[0].message).toBe('Passwords do not match');
  });

  it('requires both fields and strips unknown ones', () => {
    expect(
      resetPasswordSchema.validate({ new_password: 'NewStrongPassword456!' }).error
    ).toBeDefined();

    const { error, value } = resetPasswordSchema.validate({
      new_password: 'NewStrongPassword456!',
      confirm_password: 'NewStrongPassword456!',
      user_id: 'attacker-controlled',
    });

    expect(error).toBeUndefined();
    expect(value.user_id).toBeUndefined();
  });
});
