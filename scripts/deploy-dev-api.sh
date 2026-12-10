#!/bin/sh
# Recreate the Development API from the image published by a vX.Y.Z tag.
# Fails when Ansible cannot replace the container or /health does not answer.
# Production is not a target. The script does not print key or vault material.
set -eu

TRACKING_REPO_URL="${TRACKING_REPO_URL:-https://gitlab.com/jala-university1/cohort-5/ES.CSSD-245.GA.T2.26.M2/SD/group-b/grupo-2/devops/tracking.git}"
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
if ! printf '%s\n' "$RAW" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$'; then
  printf 'Development deploy accepts only an exact vX.Y.Z tag, got: %s\n' "${RAW:-<empty>}" >&2
  exit 1
fi
VERSION="${RAW#v}"

require_var DEV_TARGET_HOST_IP
require_var DEV_TARGET_SSH_USER
require_var DEV_BASTION_HOST
require_var DEV_BASTION_USER
require_var DEV_PUBLIC_HOSTNAME
require_var DEV_VAULT_PASSWORD
require_var DEV_VAULT_YML
require_var DEV_TARGET_SSH_KEY
require_var DEV_BASTION_SSH_KEY

if [ -z "${TRACKING_CLONE_TOKEN:-}${CI_JOB_TOKEN:-}" ]; then
  printf 'Missing required variable: TRACKING_CLONE_TOKEN or CI_JOB_TOKEN\n' >&2
  exit 1
fi

if [ -n "${TRACKING_CLONE_TOKEN:-}" ]; then
  GIT_USERNAME="${TRACKING_CLONE_USERNAME:-oauth2}"
  GIT_PASSWORD="$TRACKING_CLONE_TOKEN"
else
  GIT_USERNAME=gitlab-ci-token
  GIT_PASSWORD="$CI_JOB_TOKEN"
fi

WORK="$(mktemp -d)"
ASKPASS="$(mktemp)"
cleanup() {
  rm -f "$ASKPASS" "$HOME/.ssh/qatu-target" "$HOME/.ssh/qatu-bastion"
  rm -rf "$WORK"
}
trap cleanup EXIT

cat >"$ASKPASS" <<'EOF'
#!/bin/sh
case "$1" in
  *Username*) printf '%s\n' "$GIT_USERNAME" ;;
  *) printf '%s\n' "$GIT_PASSWORD" ;;
esac
EOF
chmod 700 "$ASKPASS"

export GIT_USERNAME GIT_PASSWORD
export GIT_ASKPASS="$ASKPASS"
export GIT_TERMINAL_PROMPT=0

printf 'Cloning tracking %s at %s\n' "$TRACKING_REPO_URL" "$TRACKING_REF"
git clone --depth 1 --branch "$TRACKING_REF" "$TRACKING_REPO_URL" "$WORK/tracking"

install -d -m 700 "$HOME/.ssh"
write_secret "$HOME/.ssh/qatu-bastion" "$DEV_BASTION_SSH_KEY"
write_secret "$HOME/.ssh/qatu-target" "$DEV_TARGET_SSH_KEY"
cat >"$HOME/.ssh/config" <<EOF
Host $DEV_BASTION_HOST
  User $DEV_BASTION_USER
  IdentityFile $HOME/.ssh/qatu-bastion
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
EOF
chmod 600 "$HOME/.ssh/config"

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
export USER_KEY_PATH="$HOME/.ssh/qatu-target"
export API_IMAGE="ghcr.io/jalau-capstones/qatu-api:DEV-${VERSION}"
export API_IMAGE_VERSION="DEV-${VERSION}"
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

printf 'Recreating %s on the development host\n' "$API_IMAGE"
ansible-playbook \
  -i inventories/dev/hosts.yml \
  playbooks/deploy-dev-api.yml \
  --vault-password-file "$VAULT_PASS_FILE"
