import dotenv from 'dotenv';

dotenv.config();

const PRODUCTION_REQUIRED_VARIABLES = [
  'DATABASE_URL',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
];

const DEVELOPMENT_DEFAULTS = {
  databaseUrl: 'postgresql://localhost:5432/qatu_dev',
  supabaseUrl: 'http://localhost:54321',
  rabbitMqUrl: 'amqp://localhost:5672',
};

function parsePositiveInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseTrustProxy(value, nodeEnv) {
  if (value === undefined || value === '') {
    return nodeEnv === 'production' ? 1 : false;
  }
  if (value === 'false' || value === '0') {
    return false;
  }
  const hops = parseInt(value, 10);
  return Number.isInteger(hops) && hops > 0 ? hops : 1;
}

function getMissingVariables(source, variables) {
  return variables.filter((key) => {
    const value = Reflect.get(source, key);
    return typeof value !== 'string' || value.trim() === '';
  });
}

function validateProductionConfig(source, isProduction, rabbitMqEnabled) {
  if (!isProduction) return;

  const requiredVariables = rabbitMqEnabled
    ? [...PRODUCTION_REQUIRED_VARIABLES, 'RABBITMQ_URL']
    : PRODUCTION_REQUIRED_VARIABLES;
  const missingVariables = getMissingVariables(source, requiredVariables);
  if (missingVariables.length === 0) return;

  throw new Error(
    `Missing required production environment variables: ${missingVariables.join(', ')}`
  );
}

function resolveEnvironmentValue(source, key, isProduction, developmentDefault = '') {
  return Reflect.get(source, key) || (isProduction ? '' : developmentDefault);
}

function resolveSupabaseConfig(source, isProduction) {
  const supabaseUrl = resolveEnvironmentValue(
    source,
    'SUPABASE_URL',
    isProduction,
    DEVELOPMENT_DEFAULTS.supabaseUrl
  );
  const supabaseStoragePublicUrl =
    source.SUPABASE_STORAGE_PUBLIC_URL ||
    source.SUPABASE_STORAGE_URL ||
    `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public`;

  return {
    SUPABASE_URL: supabaseUrl,
    SUPABASE_ANON_KEY: source.SUPABASE_ANON_KEY || '',
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY || source.SUPABASE_ANON_KEY || '',
    SUPABASE_STORAGE_PUBLIC_URL: supabaseStoragePublicUrl,
    SUPABASE_STORAGE_URL: supabaseStoragePublicUrl,
    SUPABASE_STORAGE_BUCKET: source.SUPABASE_STORAGE_BUCKET || 'avatars',
  };
}

function resolveAllowedOrigins(source, frontendUrl) {
  if (!source.ALLOWED_ORIGINS) return [frontendUrl, 'http://localhost:3000'];
  return source.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim());
}

/**
 * Validates and normalizes environment variables for the application.
 */
function createEnvConfig(source = process.env) {
  const nodeEnv = source.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const port = parseInt(source.PORT || '3000', 10);
  const rabbitMqEnabled = source.RABBITMQ_ENABLED === 'true';
  validateProductionConfig(source, isProduction, rabbitMqEnabled);

  const publicAppUrl = (source.PUBLIC_APP_URL || '').trim();
  const frontendUrl = source.FRONTEND_URL || 'http://localhost:5173';
  const supabaseConfig = resolveSupabaseConfig(source, isProduction);

  return {
    NODE_ENV: nodeEnv,
    PORT: Number.isNaN(port) ? 3000 : port,
    TRUST_PROXY: parseTrustProxy(source.TRUST_PROXY, nodeEnv),
    DATABASE_URL: resolveEnvironmentValue(
      source,
      'DATABASE_URL',
      isProduction,
      DEVELOPMENT_DEFAULTS.databaseUrl
    ),
    ...supabaseConfig,
    PUBLIC_APP_URL: publicAppUrl,
    AUDIT_LOG_PATH: source.AUDIT_LOG_PATH || 'logs/audit.jsonl',
    RABBITMQ_URL: resolveEnvironmentValue(
      source,
      'RABBITMQ_URL',
      isProduction,
      DEVELOPMENT_DEFAULTS.rabbitMqUrl
    ),
    // Off unless enabled, so tests and CI never need a broker.
    // Messaging (ADR-014). Off unless explicitly enabled so tests/CI never need a broker.
    RABBITMQ_ENABLED: rabbitMqEnabled,
    RABBITMQ_VHOST: source.RABBITMQ_VHOST || null,
    RABBITMQ_EXCHANGE: source.RABBITMQ_EXCHANGE || 'qatu.events',
    RABBITMQ_NOTIFICATIONS_QUEUE: source.RABBITMQ_NOTIFICATIONS_QUEUE || 'qatu.notifications',
    RABBITMQ_DLX: source.RABBITMQ_DLX || 'qatu.dlx',
    RABBITMQ_DLQ: source.RABBITMQ_DLQ || 'qatu.notifications.dlq',
    OUTBOX_POLL_INTERVAL_MS: parsePositiveInt(source.OUTBOX_POLL_INTERVAL_MS, 2000),
    OUTBOX_MAX_ATTEMPTS: parsePositiveInt(source.OUTBOX_MAX_ATTEMPTS, 3),
    JWT_SECRET: source.JWT_SECRET || '',
    FRONTEND_URL: frontendUrl,
    ALLOWED_ORIGINS: resolveAllowedOrigins(source, frontendUrl),
    isProduction,
    isTest: nodeEnv === 'test',
    isDevelopment: nodeEnv === 'development',
  };
}

export const env = createEnvConfig();
export { createEnvConfig };
