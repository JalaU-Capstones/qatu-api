#!/bin/sh
# Recreate the Development API from the image published by a vX.Y.Z tag.
# Fails when Ansible cannot replace the container or /health does not answer.
# Production is not a target. The script does not print key or vault material.
set -eu

if [ -n "${TRACKING_REPO_URL:-}" ] && [ -n "${TRACKING_REPOSITORY:-}" ] &&
   [ "$TRACKING_REPO_URL" != "$TRACKING_REPOSITORY" ]; then
  printf 'TRACKING_REPO_URL and TRACKING_REPOSITORY disagree.\n' >&2
  exit 1
fi
TRACKING_REPO_URL="${TRACKING_REPO_URL:-${TRACKING_REPOSITORY:-https://github.com/JalaU-Capstones/tracking.git}}"
TRACKING_REF="${TRACKING_REF:-main}"

require_var() {
  eval "value=\${$1:-}"
  if [ -z "$value" ]; then
    printf 'Missing required variable: %s\n' "$1" >&2
    exit 1
  fi
}

write_secret() {
  dest="$1"
  value="$2"
  if [ -f "$value" ]; then
    cp "$value" "$dest"
  else
    printf '%s\n' "$value" >"$dest"
  fi
  chmod 600 "$dest"
}

RAW="${VERSION:-${CI_COMMIT_TAG:-${GITHUB_REF_NAME:-}}}"
resolve_latest_dev_tag() {
  REGISTRY_REPOSITORY="${DEV_REGISTRY_REPOSITORY:-ghcr.io/jalau-capstones/qatu-api}"
  REGISTRY_HOST="${DEV_REGISTRY_HOST:-ghcr.io}"
  PACKAGE_PATH="${REGISTRY_REPOSITORY#*/}"

  TOKEN_URL="https://${REGISTRY_HOST}/token?scope=repository:${PACKAGE_PATH}:pull"
  if [ -n "${DEV_REGISTRY_TOKEN:-}" ]; then
    AUTH_HEADER="Bearer ${DEV_REGISTRY_TOKEN}"
  else
    AUTH_HEADER=""
  fi

  if [ -n "$AUTH_HEADER" ]; then
    TOKEN="$(curl -fsSL -H "Authorization: $AUTH_HEADER" "$TOKEN_URL" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("token",""))')" || true
  else
    TOKEN="$(curl -fsSL "$TOKEN_URL" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("token",""))')" || true
  fi
  if [ -z "$TOKEN" ]; then
    printf 'Unable to authenticate to the registry or registry is rate-limited.\n' >&2
    exit 1
  fi

  TAGS="$(curl -fsSL -H "Authorization: Bearer $TOKEN" "https://${REGISTRY_HOST}/v2/${PACKAGE_PATH}/tags/list?n=1000")" || {
    printf 'Unable to list registry tags; check registry connectivity or rate limits.\n' >&2
    exit 1
  }

  printf '%s' "$TAGS" | python3 scripts/resolve-dev-tag.py
}

DEV_IMAGE="${DEV_API_IMAGE:-${API_IMAGE:-}}"
DEV_VERSION="${DEV_API_IMAGE_VERSION:-${API_IMAGE_VERSION:-}}"

if [ -n "$DEV_IMAGE" ]; then
  IMAGE_TAG="${DEV_IMAGE##*:}"
  if [ -n "$DEV_VERSION" ] && [ "$DEV_VERSION" != "$IMAGE_TAG" ]; then
    printf 'Development image tag %s and DEV_API_IMAGE_VERSION %s disagree.\n' "$IMAGE_TAG" "$DEV_VERSION" >&2
    exit 1
  fi
  DEV_VERSION="$IMAGE_TAG"
fi

if [ -n "$DEV_VERSION" ]; then
  if ! printf '%s\n' "$DEV_VERSION" | grep -Eq '^DEV-[0-9]+\.[0-9]+\.[0-9]+$'; then
    printf 'Development version must use DEV-X.Y.Z, got: %s\n' "$DEV_VERSION" >&2
    exit 1
  fi
  VERSION="$DEV_VERSION"
elif printf '%s\n' "$RAW" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$'; then
  VERSION="DEV-${RAW#v}"
elif printf '%s\n' "$RAW" | grep -Eq '^DEV-[0-9]+\.[0-9]+\.[0-9]+$'; then
  VERSION="$RAW"
elif [ -n "${RAW:-}" ]; then
  printf 'Development deploy accepts vX.Y.Z or DEV-X.Y.Z, got: %s\n' "$RAW" >&2
  exit 1
else
  VERSION="$(resolve_latest_dev_tag)"
  if [ "$VERSION" = "NO_DEV_TAG" ] || [ -z "$VERSION" ]; then
    printf 'No published DEV-X.Y.Z image tag was found.\n' >&2
    exit 1
  fi
fi

require_var DEV_TARGET_HOST_IP
require_var DEV_TARGET_SSH_USER
require_var DEV_BASTION_HOST
require_var DEV_BASTION_USER
require_var DEV_PUBLIC_HOSTNAME
require_var DEV_VAULT_PASSWORD
require_var DEV_VAULT_YML
require_var DEV_TARGET_SSH_KEY
require_var DEV_BASTION_SSH_KEY

if [ -n "${TRACKING_CLONE_TOKEN:-}" ]; then
  GIT_USERNAME="${TRACKING_CLONE_USERNAME:-oauth2}"
  GIT_PASSWORD="$TRACKING_CLONE_TOKEN"
elif [ -n "${CI_JOB_TOKEN:-}" ]; then
  GIT_USERNAME=gitlab-ci-token
  GIT_PASSWORD="$CI_JOB_TOKEN"
fi

WORK="$(mktemp -d)"
ASKPASS="$(mktemp)"
cleanup() {
  for sock in "$WORK/.ssh"/cm-* "$WORK/.ssh/cp"/*; do
    [ -S "$sock" ] && ssh -S "$sock" -O exit dummy >/dev/null 2>&1 || true
  done
  rm -f "$ASKPASS"
  rm -rf "$WORK"
}
trap cleanup EXIT
umask 077

if [ -n "${GIT_PASSWORD:-}" ]; then
  cat >"$ASKPASS" <<'EOF'
#!/bin/sh
case "$1" in
  *Username*) printf '%s\n' "$GIT_USERNAME" ;;
  *) printf '%s\n' "$GIT_PASSWORD" ;;
esac
EOF
  chmod 700 "$ASKPASS"
  export GIT_USERNAME GIT_PASSWORD GIT_ASKPASS="$ASKPASS"
fi
export GIT_TERMINAL_PROMPT=0

printf 'Cloning tracking %s at %s\n' "$TRACKING_REPO_URL" "$TRACKING_REF"
git clone --depth 1 --branch "$TRACKING_REF" "$TRACKING_REPO_URL" "$WORK/tracking"

install -d -m 700 "$WORK/.ssh" "$WORK/.ssh/cp"
write_secret "$WORK/.ssh/qatu-bastion" "$DEV_BASTION_SSH_KEY"
write_secret "$WORK/.ssh/qatu-target" "$DEV_TARGET_SSH_KEY"
cat >"$WORK/.ssh/config" <<EOF
Host $DEV_BASTION_HOST
  User $DEV_BASTION_USER
  IdentityFile $WORK/.ssh/qatu-bastion
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
  ControlMaster auto
  ControlPersist 120s
  ControlPath $WORK/.ssh/cm-%C
  ServerAliveInterval 30
  ServerAliveCountMax 6
  TCPKeepAlive yes
  ConnectTimeout 30

Host *
  ServerAliveInterval 30
  ServerAliveCountMax 6
  TCPKeepAlive yes
  ConnectTimeout 30
EOF
chmod 600 "$WORK/.ssh/config"
export ANSIBLE_SSH_CONTROL_PATH_DIR="$WORK/.ssh/cp"
export ANSIBLE_SSH_ARGS="-F $WORK/.ssh/config -C -o ControlMaster=auto -o ControlPersist=120s"

write_secret "$WORK/tracking/inventories/dev/group_vars/all/vault.yml" "$DEV_VAULT_YML"
if [ -f "$DEV_VAULT_PASSWORD" ]; then
  VAULT_PASS_FILE="$DEV_VAULT_PASSWORD"
else
  VAULT_PASS_FILE="$WORK/vault-pass"
  printf '%s\n' "$DEV_VAULT_PASSWORD" >"$VAULT_PASS_FILE"
  chmod 600 "$VAULT_PASS_FILE"
fi

export TARGET_HOST_IP="$DEV_TARGET_HOST_IP"
export TARGET_SSH_USER="$DEV_TARGET_SSH_USER"
export BASTION_HOST="$DEV_BASTION_HOST"
export BASTION_USER="$DEV_BASTION_USER"
export PUBLIC_HOSTNAME="$DEV_PUBLIC_HOSTNAME"
export USER_KEY_PATH="$WORK/.ssh/qatu-target"
export API_IMAGE="${DEV_IMAGE:-ghcr.io/jalau-capstones/qatu-api:${VERSION}}"
export API_IMAGE_VERSION="${VERSION}"
export API_HOST_PORT="${API_HOST_PORT:-5000}"
export API_INTERNAL_PORT="${API_INTERNAL_PORT:-3000}"
if ! printf '%s' "$API_HOST_PORT" | grep -Eq '^[0-9]+$' ||
   [ "$API_HOST_PORT" -lt 1 ] || [ "$API_HOST_PORT" -gt 65535 ]; then
  printf 'API_HOST_PORT must be a valid port number, got: %s\n' "$API_HOST_PORT" >&2
  exit 1
fi
if ! printf '%s' "$API_INTERNAL_PORT" | grep -Eq '^[0-9]+$' ||
   [ "$API_INTERNAL_PORT" -lt 1 ] || [ "$API_INTERNAL_PORT" -gt 65535 ]; then
  printf 'API_INTERNAL_PORT must be a valid port number, got: %s\n' "$API_INTERNAL_PORT" >&2
  exit 1
fi
if [ -n "${DEV_FRONTEND_URL:-}" ]; then
  export FRONTEND_URL="$DEV_FRONTEND_URL"
fi
if [ -n "${DEV_API_URL:-}" ]; then
  export API_URL="$DEV_API_URL"
fi
if [ -n "${DEV_CORS_ALLOWED_ORIGINS:-}" ]; then
  export CORS_ALLOWED_ORIGINS="$DEV_CORS_ALLOWED_ORIGINS"
fi

cd "$WORK/tracking"
ansible-galaxy collection install -r requirements.yml -p collections
export ANSIBLE_CONFIG="$WORK/tracking/ansible.cfg"
export ANSIBLE_COLLECTIONS_PATH="$WORK/tracking/collections"

umask 077
cat >.env <<EOF
TARGET_HOST_IP=$DEV_TARGET_HOST_IP
TARGET_SSH_USER=$DEV_TARGET_SSH_USER
BASTION_HOST=$DEV_BASTION_HOST
BASTION_USER=$DEV_BASTION_USER
PUBLIC_HOSTNAME=$DEV_PUBLIC_HOSTNAME
USER_KEY_PATH=$WORK/.ssh/qatu-target
API_IMAGE=$API_IMAGE
API_IMAGE_VERSION=$API_IMAGE_VERSION
API_HOST_PORT=$API_HOST_PORT
API_INTERNAL_PORT=$API_INTERNAL_PORT
EOF
chmod 600 .env

. ./scripts/load-env.sh
printf 'Recreating %s on the development host\n' "$API_IMAGE"
ansible-playbook \
  -i inventories/dev/hosts.yml \
  playbooks/deploy-dev-api.yml \
  --vault-password-file "$VAULT_PASS_FILE"
