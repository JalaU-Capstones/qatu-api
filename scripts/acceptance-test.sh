#!/bin/sh
# Curl acceptance checks against the deployed Development API.
# Passes only when every endpoint returns the expected HTTP status.
# ACCEPTANCE_BASE_URL is required and must be set in CI, not in this file.
set -eu

if [ -z "${ACCEPTANCE_BASE_URL:-}" ]; then
  printf 'ACCEPTANCE_BASE_URL is required\n' >&2
  exit 1
fi
BASE="${ACCEPTANCE_BASE_URL%/}"
RETRIES="${ACCEPTANCE_RETRIES:-5}"
DELAY="${ACCEPTANCE_RETRY_DELAY:-3}"
TIMEOUT="${ACCEPTANCE_TIMEOUT:-20}"

check() {
  path="$1"
  expected="$2"
  attempt=1
  while [ "$attempt" -le "$RETRIES" ]; do
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time "$TIMEOUT" "${BASE}${path}" || printf '000')"
    if [ "$code" = "$expected" ]; then
      printf 'OK %s %s\n' "$code" "$path"
      return 0
    fi
    printf 'attempt %s/%s got %s for %s (expected %s)\n' "$attempt" "$RETRIES" "$code" "$path" "$expected"
    attempt=$((attempt + 1))
    if [ "$attempt" -le "$RETRIES" ]; then
      sleep "$DELAY"
    fi
  done
  printf 'FAIL %s expected %s\n' "$path" "$expected" >&2
  exit 1
}

printf 'Acceptance target configured\n'

# Six public endpoints. The lab criterion is HTTP 200.
check /health 200
check /v1/products 200
check '/v1/products?page=1&limit=1' 200
check '/v1/products?page=1&limit=5&sort_by=name&sort_order=asc' 200
check /v1/categories 200
check '/v1/categories?page=1&limit=5' 200

#Protected routes must reject anonymous callers. Empty login is 400, not 401
check /v1/conversations 401
check /v1/cart 401

printf 'Acceptance passed\n'
