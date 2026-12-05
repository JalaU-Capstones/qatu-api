#!/bin/sh
# Run before acceptance on main.
# Pending schema changes are applied only when CD_DATABASE_URL is set in CI.
# Otherwise the Development container already ran db:migrate in
# docker/entrypoint.sh before it started listening. This job then waits
# until GET /health returns 200.
set -eu

if [ -z "${ACCEPTANCE_BASE_URL:-}" ]; then
  printf 'ACCEPTANCE_BASE_URL is required\n' >&2
  exit 1
fi

if [ -n "${CD_DATABASE_URL:-}" ]; then
  printf 'Applying pending migrations from CI\n'
  DATABASE_URL="$CD_DATABASE_URL" NODE_ENV=test pnpm db:migrate
else
  printf 'CD_DATABASE_URL is unset. Migrations run in the container entrypoint\n'
fi

node <<'EOF'
const base = process.env.ACCEPTANCE_BASE_URL.replace(/\/$/, '');
const retries = Number(process.env.ACCEPTANCE_RETRIES || 5);
const delayMs = Number(process.env.ACCEPTANCE_RETRY_DELAY || 3) * 1000;
const timeoutMs = Number(process.env.ACCEPTANCE_TIMEOUT || 20) * 1000;

async function main() {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(`${base}/health`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 200) {
        console.log('OK 200 /health');
        return;
      }
      console.log(`attempt ${attempt}/${retries} got ${response.status} for /health`);
    } catch {
      console.log(`attempt ${attempt}/${retries} could not reach /health`);
    }
    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  console.error('FAIL /health expected 200');
  process.exit(1);
}

main();
EOF
