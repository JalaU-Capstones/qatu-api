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

require_var PROD_TARGET_HOST_IP
require_var PROD_TARGET_SSH_USER
require_var PROD_BASTION_HOST
require_var PROD_BASTION_USER
require_var PROD_PUBLIC_HOSTNAME
require_var PROD_API_IMAGE
require_var PROD_API_IMAGE_VERSION
require_var PROD_VAULT_PASSWORD
require_var PROD_VAULT_YML
require_var PROD_TARGET_SSH_KEY
require_var PROD_BASTION_SSH_KEY

WORK="$(mktemp -d)"
ASKPASS="$(mktemp)"
cleanup() {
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

install -d -m 700 "$WORK/.ssh"
write_secret "$WORK/.ssh/qatu-bastion" "$PROD_BASTION_SSH_KEY"
write_secret "$WORK/.ssh/qatu-target" "$PROD_TARGET_SSH_KEY"
cat >"$WORK/.ssh/config" <<EOF
Host $PROD_BASTION_HOST
  User $PROD_BASTION_USER
  IdentityFile $WORK/.ssh/qatu-bastion
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
EOF
chmod 600 "$WORK/.ssh/config"
export ANSIBLE_SSH_ARGS="-F $WORK/.ssh/config"

write_secret "$WORK/tracking/inventories/prod/group_vars/all/vault.yml" "$PROD_VAULT_YML"
if [ -f "$PROD_VAULT_PASSWORD" ]; then
  VAULT_PASS_FILE="$PROD_VAULT_PASSWORD"
else
  VAULT_PASS_FILE="$WORK/vault-pass"
  printf '%s\n' "$PROD_VAULT_PASSWORD" >"$VAULT_PASS_FILE"
  chmod 600 "$VAULT_PASS_FILE"
fi

if ! printf '%s\n' "$PROD_API_IMAGE_VERSION" | grep -Eq '^LTS-[0-9]+\.[0-9]+\.[0-9]+$'; then
  printf 'Production version must use approved LTS-X.Y.Z, got: %s\n' "$PROD_API_IMAGE_VERSION" >&2
  exit 1
fi
if [ "${PROD_API_IMAGE##*:}" != "$PROD_API_IMAGE_VERSION" ]; then
  printf 'Production image tag and PROD_API_IMAGE_VERSION disagree.\n' >&2
  exit 1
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

cd "$WORK/tracking"
python3 -m pip install --user 'ansible>=9,<11'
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
EOF
chmod 600 .env

bash -c '. ./scripts/load-env.sh && ansible-playbook \
  -i inventories/prod/hosts.yml playbooks/deploy.yml \
  --vault-password-file "$1"' sh "$VAULT_PASS_FILE"
