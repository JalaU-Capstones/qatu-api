#!/bin/sh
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

trim() {
  printf '%s' "$1" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//'
}

resolve_ci_alias() {
  primary="$1"
  alias="$2"
  eval "primary_value=\${$primary:-}"
  eval "alias_value=\${$alias:-}"
  primary_value="$(trim "$primary_value")"
  alias_value="$(trim "$alias_value")"
  if [ -n "$primary_value" ]; then
    printf '%s' "$primary_value"
  elif [ -n "$alias_value" ]; then
    printf '%s' "$alias_value"
  fi
}

write_secret() {
  dest="$1"
  value="$2"
  if [ -f "$value" ]; then
    cp "$value" "$dest"
  else
    python3 - "$value" >"$dest" <<'PY'
import base64
import sys

value = sys.argv[1].strip()
if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
    value = value[1:-1]

value = value.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\\r", "\n")

if "-----BEGIN " not in value and " " not in value and "\n" not in value:
    try:
        decoded = base64.b64decode(value, validate=True)
        text = decoded.decode("utf-8")
        if "-----BEGIN " in text:
            value = text
    except Exception:
        pass

sys.stdout.write(value.rstrip("\r\n") + "\n")
PY
  fi
  chmod 600 "$dest"
  sed 's/\r$//' "$dest" >"$dest.normalized"
  mv "$dest.normalized" "$dest"
  chmod 600 "$dest"
}

PROD_API_IMAGE="$(resolve_ci_alias PROD_API_IMAGE API_IMAGE)"
PROD_API_IMAGE_VERSION="$(resolve_ci_alias PROD_API_IMAGE_VERSION API_IMAGE_VERSION)"
PROD_TARGET_HOST_IP="$(trim "$PROD_TARGET_HOST_IP")"
PROD_TARGET_SSH_USER="$(trim "$PROD_TARGET_SSH_USER")"
PROD_BASTION_HOST="$(trim "$PROD_BASTION_HOST")"
PROD_BASTION_USER="$(trim "$PROD_BASTION_USER")"
PROD_PUBLIC_HOSTNAME="$(trim "$PROD_PUBLIC_HOSTNAME")"
PROD_FRONTEND_URL="$(resolve_ci_alias PROD_FRONTEND_URL FRONTEND_URL)"
PROD_API_URL="$(resolve_ci_alias PROD_API_URL API_URL)"
PROD_CORS_ALLOWED_ORIGINS="$(resolve_ci_alias PROD_CORS_ALLOWED_ORIGINS CORS_ALLOWED_ORIGINS)"

resolve_latest_lts_tag() {
  repository="${PROD_REGISTRY_REPOSITORY:-ghcr.io/jalau-capstones/qatu-api}"
  token_url="https://ghcr.io/token?service=ghcr.io&scope=repository:jalau-capstones/qatu-api:pull"
  if [ "$repository" != "ghcr.io/jalau-capstones/qatu-api" ]; then
    printf 'Missing optional PROD_API_IMAGE; dynamic resolution is currently available for GHCR repository %s\n' "$repository" >&2
    return 1
  fi
  token="$(curl --fail --silent --show-error --max-time 10 "$token_url" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')"
  curl --fail --silent --show-error --max-time 20 \
    -H "Authorization: Bearer $token" \
    "https://ghcr.io/v2/jalau-capstones/qatu-api/tags/list?n=1000" |
    python3 -c 'import json,re,sys; tags=json.load(sys.stdin).get("tags") or []; matches=sorted((t for t in tags if re.fullmatch(r"LTS-[0-9]+\.[0-9]+\.[0-9]+",t)), key=lambda t: tuple(map(int,t[4:].split(".")))); print(matches[-1] if matches else "")'
}

if [ -z "$PROD_API_IMAGE" ] && [ -z "$PROD_API_IMAGE_VERSION" ]; then
  latest_tag="$(resolve_latest_lts_tag)"
  if [ -z "$latest_tag" ]; then
    printf 'No published ghcr.io/jalau-capstones/qatu-api:LTS-X.Y.Z tag was found.\n' >&2
    exit 1
  fi
  PROD_API_IMAGE_VERSION="$latest_tag"
  PROD_API_IMAGE="${PROD_REGISTRY_REPOSITORY:-ghcr.io/jalau-capstones/qatu-api}:$latest_tag"
elif [ -n "$PROD_API_IMAGE" ] && [ -z "$PROD_API_IMAGE_VERSION" ]; then
  image_name="${PROD_API_IMAGE%%@*}"
  PROD_API_IMAGE_VERSION="${image_name##*:}"
elif [ -z "$PROD_API_IMAGE" ] && [ -n "$PROD_API_IMAGE_VERSION" ]; then
  PROD_API_IMAGE="${PROD_REGISTRY_REPOSITORY:-ghcr.io/jalau-capstones/qatu-api}:$PROD_API_IMAGE_VERSION"
fi

require_var PROD_TARGET_HOST_IP
require_var PROD_TARGET_SSH_USER
require_var PROD_BASTION_HOST
require_var PROD_BASTION_USER
require_var PROD_PUBLIC_HOSTNAME
require_var PROD_VAULT_PASSWORD
require_var PROD_VAULT_YML
require_var PROD_TARGET_SSH_KEY
require_var PROD_BASTION_SSH_KEY

if [ -z "$PROD_API_IMAGE" ]; then
  printf 'Missing required variable: PROD_API_IMAGE (or API_IMAGE alias)\n' >&2
  exit 1
fi
if [ -z "$PROD_API_IMAGE_VERSION" ]; then
  printf 'Missing required variable: PROD_API_IMAGE_VERSION (or API_IMAGE_VERSION alias)\n' >&2
  exit 1
fi
if ! printf '%s\n' "$PROD_API_IMAGE_VERSION" | grep -Eq '^LTS-[0-9]+\.[0-9]+\.[0-9]+$'; then
  printf 'Production version must use approved LTS-X.Y.Z, got: %s\n' "$PROD_API_IMAGE_VERSION" >&2
  exit 1
fi

IMAGE_REF="$PROD_API_IMAGE"
case "$IMAGE_REF" in
  *@*)
    IMAGE_WITHOUT_DIGEST="${IMAGE_REF%%@*}"
    DIGEST="${IMAGE_REF#*@}"
    if [ "$DIGEST" = "$IMAGE_REF" ] ||
       ! printf '%s\n' "$DIGEST" | grep -Eq '^sha256:[0-9A-Fa-f]{64}$'; then
      printf 'Production image digest is invalid: %s\n' "$PROD_API_IMAGE" >&2
      exit 1
    fi
    ;;
  *)
    IMAGE_WITHOUT_DIGEST="$IMAGE_REF"
    ;;
esac

IMAGE_LAST="${IMAGE_WITHOUT_DIGEST##*/}"
case "$IMAGE_LAST" in
  *:*) IMAGE_TAG="${IMAGE_LAST##*:}" ;;
  *) IMAGE_TAG="" ;;
esac

if [ -z "$IMAGE_TAG" ]; then
  printf 'Production image must include an explicit LTS-X.Y.Z tag: %s\n' "$PROD_API_IMAGE" >&2
  exit 1
fi
if ! printf '%s\n' "$IMAGE_TAG" | grep -Eq '^LTS-[0-9]+\.[0-9]+\.[0-9]+$'; then
  printf 'Production image tag must use approved LTS-X.Y.Z, got: %s\n' "$IMAGE_TAG" >&2
  exit 1
fi
if [ "$IMAGE_TAG" != "$PROD_API_IMAGE_VERSION" ]; then
  printf 'Production image tag %s and PROD_API_IMAGE_VERSION %s disagree.\n' "$IMAGE_TAG" "$PROD_API_IMAGE_VERSION" >&2
  exit 1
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

if [ -n "${TRACKING_CLONE_TOKEN:-}" ]; then
  GIT_USERNAME="${TRACKING_CLONE_USERNAME:-oauth2}"
  GIT_PASSWORD="$TRACKING_CLONE_TOKEN"
elif [ -n "${CI_JOB_TOKEN:-}" ]; then
  GIT_USERNAME=gitlab-ci-token
  GIT_PASSWORD="$CI_JOB_TOKEN"
fi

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

git clone --depth 1 --branch "$TRACKING_REF" "$TRACKING_REPO_URL" "$WORK/tracking"

install -d -m 700 "$WORK/.ssh" "$WORK/.ssh/cp"
write_secret "$WORK/.ssh/qatu-bastion" "$PROD_BASTION_SSH_KEY"
write_secret "$WORK/.ssh/qatu-target" "$PROD_TARGET_SSH_KEY"
cat >"$WORK/.ssh/config" <<EOF
Host $PROD_BASTION_HOST
  User $PROD_BASTION_USER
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

write_secret "$WORK/tracking/inventories/prod/group_vars/all/vault.yml" "$PROD_VAULT_YML"
if [ -f "$PROD_VAULT_PASSWORD" ]; then
  VAULT_PASS_FILE="$PROD_VAULT_PASSWORD"
else
  VAULT_PASS_FILE="$WORK/vault-pass"
  printf '%s\n' "$PROD_VAULT_PASSWORD" >"$VAULT_PASS_FILE"
  chmod 600 "$VAULT_PASS_FILE"
fi

export TARGET_HOST_IP="$PROD_TARGET_HOST_IP"
export TARGET_SSH_USER="$PROD_TARGET_SSH_USER"
export BASTION_HOST="$PROD_BASTION_HOST"
export BASTION_USER="$PROD_BASTION_USER"
export PUBLIC_HOSTNAME="$PROD_PUBLIC_HOSTNAME"
export USER_KEY_PATH="$WORK/.ssh/qatu-target"
export API_IMAGE="$PROD_API_IMAGE"
export API_IMAGE_VERSION="$PROD_API_IMAGE_VERSION"
export DEPLOYMENT_SHA="${DEPLOYMENT_SHA:-${CI_COMMIT_SHA:-unknown}}"
export DEPLOY_FORCE="${DEPLOY_FORCE:-false}"
if [ -n "$PROD_FRONTEND_URL" ]; then
  export FRONTEND_URL="$PROD_FRONTEND_URL"
fi
if [ -n "$PROD_API_URL" ]; then
  export API_URL="$PROD_API_URL"
fi
if [ -n "$PROD_CORS_ALLOWED_ORIGINS" ]; then
  export CORS_ALLOWED_ORIGINS="$PROD_CORS_ALLOWED_ORIGINS"
fi

cd "$WORK/tracking"
if ! command -v ansible-playbook >/dev/null 2>&1; then
  python3 -m pip install --user 'ansible>=9,<11'
fi
export PATH="$HOME/.local/bin:$PATH"
ansible-galaxy collection install -r requirements.yml -p collections
export ANSIBLE_CONFIG="$WORK/tracking/ansible.cfg"
export ANSIBLE_COLLECTIONS_PATH="$WORK/tracking/collections"

umask 077
cat >.env <<EOF
TARGET_HOST_IP=$PROD_TARGET_HOST_IP
TARGET_SSH_USER=$PROD_TARGET_SSH_USER
BASTION_HOST=$PROD_BASTION_HOST
BASTION_USER=$PROD_BASTION_USER
PUBLIC_HOSTNAME=$PROD_PUBLIC_HOSTNAME
USER_KEY_PATH=$WORK/.ssh/qatu-target
API_IMAGE=$PROD_API_IMAGE
API_IMAGE_VERSION=$PROD_API_IMAGE_VERSION
DEPLOYMENT_SHA=$DEPLOYMENT_SHA
DEPLOY_FORCE=$DEPLOY_FORCE
EOF
if [ -n "$PROD_FRONTEND_URL" ]; then
  printf 'FRONTEND_URL=%s\n' "$PROD_FRONTEND_URL" >>.env
fi
if [ -n "$PROD_API_URL" ]; then
  printf 'API_URL=%s\n' "$PROD_API_URL" >>.env
fi
if [ -n "$PROD_CORS_ALLOWED_ORIGINS" ]; then
  printf 'CORS_ALLOWED_ORIGINS=%s\n' "$PROD_CORS_ALLOWED_ORIGINS" >>.env
fi
chmod 600 .env

bash -c '. ./scripts/load-env.sh && ansible-playbook \
  -i inventories/prod/hosts.yml playbooks/deploy-prod-api.yml \
  --vault-password-file "$1"' sh "$VAULT_PASS_FILE"
