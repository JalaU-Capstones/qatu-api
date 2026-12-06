import { URL } from 'node:url';
import { describe, it, expect } from 'vitest';
import { createEnvConfig, env } from '../env.js';
import { createSupabaseClient } from '../supabase.js';

describe('Environment & Supabase Configuration', () => {
  it('should export a valid env object with defaults', () => {
    expect(env).toBeDefined();
    expect(env.PORT).toBeDefined();
    expect(Array.isArray(env.ALLOWED_ORIGINS)).toBe(true);
  });

  it('should parse custom environment variables accurately', () => {
    const customConfig = createEnvConfig({
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL: 'postgresql://remote:5432/db',
      SUPABASE_URL: 'https://custom.supabase.co',
      SUPABASE_ANON_KEY: 'configured-anon-value',
      SUPABASE_SERVICE_ROLE_KEY: 'configured-service-value',
      ALLOWED_ORIGINS: 'https://qatu.example.com, https://admin.qatu.example.com',
    });

    expect(customConfig.isProduction).toBe(true);
    expect(customConfig.PORT).toBe(8080);
    expect(customConfig.DATABASE_URL).toBe('postgresql://remote:5432/db');
    expect(customConfig.SUPABASE_URL).toBe('https://custom.supabase.co');
    expect(customConfig.SUPABASE_STORAGE_PUBLIC_URL).toBe(
      'https://custom.supabase.co/storage/v1/object/public'
    );
    expect(customConfig.SUPABASE_SERVICE_ROLE_KEY).toBe('configured-service-value');
    expect(customConfig.ALLOWED_ORIGINS).toEqual([
      'https://qatu.example.com',
      'https://admin.qatu.example.com',
    ]);
  });

  it('requires configured Supabase and database credentials in production', () => {
    expect(() => createEnvConfig({ NODE_ENV: 'production' })).toThrow(
      'Missing required production environment variables: DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY'
    );
  });

  it('requires a broker URL in production only when messaging is enabled', () => {
    const config = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://db.example/qatu',
      SUPABASE_URL: 'https://custom.supabase.co',
      SUPABASE_ANON_KEY: 'configured-anon-value',
      SUPABASE_SERVICE_ROLE_KEY: 'configured-service-value',
      RABBITMQ_ENABLED: 'true',
    };

    expect(() => createEnvConfig(config)).toThrow(
      'Missing required production environment variables: RABBITMQ_URL'
    );
    expect(
      createEnvConfig({ ...config, RABBITMQ_URL: 'amqps://broker.example' }).RABBITMQ_ENABLED
    ).toBe(true);
  });

  it('does not fall back to a hard-coded JWT secret', () => {
    expect(createEnvConfig({}).JWT_SECRET).toBe('');
  });

  it('does not use the anonymous key as the service-role key', () => {
    const config = createEnvConfig({ SUPABASE_ANON_KEY: 'configured-anon-value' });

    expect(config.SUPABASE_SERVICE_ROLE_KEY).toBe('');
  });

  it('keeps development and test defaults free of embedded credentials', () => {
    for (const NODE_ENV of ['development', 'test']) {
      const config = createEnvConfig({ NODE_ENV });
      const databaseUrl = new URL(config.DATABASE_URL);
      const brokerUrl = new URL(config.RABBITMQ_URL);

      expect(config.NODE_ENV).toBe(NODE_ENV);
      expect(databaseUrl.username).toBe('');
      expect(databaseUrl.password).toBe('');
      expect(brokerUrl.username).toBe('');
      expect(brokerUrl.password).toBe('');
      expect(config.SUPABASE_ANON_KEY).toBe('');
      expect(config.SUPABASE_SERVICE_ROLE_KEY).toBe('');
    }
  });

  it('should fallback to default PORT if invalid number provided', () => {
    const config = createEnvConfig({ PORT: 'not-a-number' });
    expect(config.PORT).toBe(3000);
  });

  describe('storage public URL configuration', () => {
    it('defaults to ${SUPABASE_URL}/storage/v1/object/public when unset', () => {
      const config = createEnvConfig({ SUPABASE_URL: 'http://localhost:54321' });
      expect(config.SUPABASE_STORAGE_PUBLIC_URL).toBe(
        'http://localhost:54321/storage/v1/object/public'
      );
      expect(config.SUPABASE_STORAGE_URL).toBe(config.SUPABASE_STORAGE_PUBLIC_URL);
    });

    it('uses custom SUPABASE_STORAGE_PUBLIC_URL when provided', () => {
      const config = createEnvConfig({
        SUPABASE_URL: 'http://host.docker.internal:54321',
        SUPABASE_STORAGE_PUBLIC_URL: 'http://localhost:54321/storage/v1/object/public',
      });
      expect(config.SUPABASE_URL).toBe('http://host.docker.internal:54321');
      expect(config.SUPABASE_STORAGE_PUBLIC_URL).toBe(
        'http://localhost:54321/storage/v1/object/public'
      );
    });

    it('falls back to SUPABASE_STORAGE_URL when SUPABASE_STORAGE_PUBLIC_URL is not set', () => {
      const config = createEnvConfig({
        SUPABASE_STORAGE_URL: 'https://cdn.example.com/storage/v1/object/public',
      });
      expect(config.SUPABASE_STORAGE_PUBLIC_URL).toBe(
        'https://cdn.example.com/storage/v1/object/public'
      );
    });
  });

  it('should throw an error in createSupabaseClient if URL is missing', () => {
    expect(() => createSupabaseClient('', 'some-key')).toThrow('SUPABASE_URL is required');
  });

  it('should throw an error in createSupabaseClient if key is missing', () => {
    expect(() => createSupabaseClient('https://example.supabase.co', '')).toThrow(
      'SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY is required'
    );
  });

  it('should return a supabase client when valid credentials are provided', () => {
    const client = createSupabaseClient('https://example.supabase.co', 'valid-anon-key');
    expect(client).toBeDefined();
    expect(client.auth).toBeDefined();
  });
  describe('messaging configuration (ADR-014)', () => {
    it('keeps messaging OFF by default so tests and CI never need a broker', () => {
      const config = createEnvConfig({});

      expect(config.RABBITMQ_ENABLED).toBe(false);
      expect(config.RABBITMQ_VHOST).toBeNull();
      expect(config.RABBITMQ_EXCHANGE).toBe('qatu.events');
      expect(config.RABBITMQ_NOTIFICATIONS_QUEUE).toBe('qatu.notifications');
      expect(config.RABBITMQ_DLX).toBe('qatu.dlx');
      expect(config.RABBITMQ_DLQ).toBe('qatu.notifications.dlq');
      expect(config.OUTBOX_POLL_INTERVAL_MS).toBe(2000);
      expect(config.OUTBOX_MAX_ATTEMPTS).toBe(3);
    });

    it('only enables messaging for the exact string "true"', () => {
      expect(createEnvConfig({ RABBITMQ_ENABLED: 'true' }).RABBITMQ_ENABLED).toBe(true);
      expect(createEnvConfig({ RABBITMQ_ENABLED: '1' }).RABBITMQ_ENABLED).toBe(false);
      expect(createEnvConfig({ RABBITMQ_ENABLED: 'false' }).RABBITMQ_ENABLED).toBe(false);
    });

    it('reads custom values and falls back on invalid numbers', () => {
      const config = createEnvConfig({
        RABBITMQ_VHOST: 'qatu-prod',
        OUTBOX_POLL_INTERVAL_MS: '5000',
        OUTBOX_MAX_ATTEMPTS: 'abc',
      });

      expect(config.RABBITMQ_VHOST).toBe('qatu-prod');
      expect(config.OUTBOX_POLL_INTERVAL_MS).toBe(5000);
      expect(config.OUTBOX_MAX_ATTEMPTS).toBe(3);
    });
  });
});
