#!/bin/sh
# Retag the published DEV image to LTS and copy that manifest to GHCR and
# the GitLab Container Registry. Refuses to move an existing LTS tag to a
# different digest. Does not rebuild the image.
#
# Required env: GITLAB_IMAGE, GITLAB_REGISTRY_USER, GITLAB_REGISTRY_PASSWORD,
#               GHCR_USERNAME, GHCR_TOKEN.
# Optional: VERSION (defaults to package.json), GITLAB_REGISTRY, GHCR_IMAGE,
#           LTS_OUTAGE_NOTE, LTS_RESYNC.
# LTS_OUTAGE_NOTE does not check the other CI. Set it only when both providers
# already passed this commit and one is down. Record the status page and time.
set -eu

VERSION="${VERSION:-}"
if [ -z "$VERSION" ] && [ -n "${CI_COMMIT_TAG:-}" ]; then
  VERSION="${CI_COMMIT_TAG#v}"
fi
if [ -z "$VERSION" ]; then
  VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' package.json | head -1)"
fi
VERSION="${VERSION#v}"
if [ -z "$VERSION" ]; then
  printf 'Could not resolve the release version\n' >&2
  exit 1
fi

GITLAB_REGISTRY="${GITLAB_REGISTRY:-registry.gitlab.com}"
GHCR_IMAGE="${GHCR_IMAGE:-ghcr.io/jalau-capstones/qatu-api}"
if [ -z "${GITLAB_IMAGE:-}" ]; then
  printf 'GITLAB_IMAGE is required\n' >&2
  exit 1
fi
DEV_TAG="DEV-${VERSION}"
LTS_TAG="LTS-${VERSION}"

if [ -z "${GITLAB_REGISTRY_USER:-}" ] || [ -z "${GITLAB_REGISTRY_PASSWORD:-}" ]; then
  printf 'GitLab registry credentials are missing\n' >&2
  exit 1
fi
if [ -z "${GHCR_USERNAME:-}" ] || [ -z "${GHCR_TOKEN:-}" ]; then
  printf 'GHCR credentials are missing\n' >&2
  exit 1
fi

if [ -n "${LTS_OUTAGE_NOTE:-}" ]; then
  printf 'Provider outage exception recorded. Acceptance still runs on this CI.\n'
fi

printf '%s' "$GITLAB_REGISTRY_PASSWORD" | docker login "$GITLAB_REGISTRY" --username "$GITLAB_REGISTRY_USER" --password-stdin
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io --username "$GHCR_USERNAME" --password-stdin

digest_of() {
  if output=$(docker buildx imagetools inspect "$1" 2>&1); then
    digest="$(printf '%s\n' "$output" | awk '/^Digest:[[:space:]]*/ {print $2; exit}')"
    if printf '%s\n' "$digest" | grep -Eq '^sha256:[a-f0-9]{64}$'; then
      printf '%s\n' "$digest"
      return 0
    fi
    printf 'Unexpected digest output while inspecting %s: %s\n' "$1" "$output" >&2
    return 1
  else
    status=$?
    case "$output" in
      *"not found"*|*"manifest unknown"*)
        return 0
        ;;
      *)
        printf 'Failed to inspect %s: %s\n' "$1" "$output" >&2
        return "$status"
        ;;
    esac
  fi
}

single_manifest_child_digest() {
  image_ref="$1"
  docker buildx imagetools inspect "$image_ref" 2>/dev/null |
    awk '
      /^[[:space:]]+Name:[[:space:]]+.*@sha256:/ {
        child_digest = $0
        sub(/^.*@/, "", child_digest)
        count++
      }
      END {
        if (count == 1) {
          print child_digest
        }
      }
    '
}

target_matches_source() {
  image_ref="$1"
  top_digest="$2"
  if [ "$top_digest" = "$SOURCE_DIGEST" ]; then
    return 0
  fi
  if [ -z "$top_digest" ]; then
    return 1
  fi

  child_digest="$(single_manifest_child_digest "$image_ref")"
  [ "$child_digest" = "$SOURCE_DIGEST" ]
}

SOURCE="${GITLAB_IMAGE}:${DEV_TAG}"
SOURCE_DIGEST="$(digest_of "$SOURCE")"
if [ -z "$SOURCE_DIGEST" ]; then
  SOURCE="${GHCR_IMAGE}:${DEV_TAG}"
  SOURCE_DIGEST="$(digest_of "$SOURCE")"
fi
if [ -z "$SOURCE_DIGEST" ]; then
  printf 'DEV tag %s was not found in GitLab registry or GHCR\n' "$DEV_TAG" >&2
  exit 1
fi
printf 'Source %s %s\n' "$SOURCE" "$SOURCE_DIGEST"

promote_one() {
  target="$1"
  current="$(digest_of "$target")"

  if target_matches_source "$target" "$current"; then
    if [ "$current" = "$SOURCE_DIGEST" ]; then
      printf 'Already promoted: %s\n' "$target"
    else
      printf 'Already promoted (single-manifest list): %s index=%s manifest=%s\n' \
        "$target" "$current" "$SOURCE_DIGEST"
    fi
    return 0
  fi

  if [ -n "$current" ] && [ "$current" != "$SOURCE_DIGEST" ]; then
    if [ "${LTS_RESYNC:-false}" = "true" ]; then
      printf 'LTS resync authorized: moving %s from %s to %s\n' "$target" "$current" "$SOURCE_DIGEST"
      docker buildx imagetools create --prefer-index=false --tag "$target" "$SOURCE"
      return 0
    fi
    printf 'Refusing to move %s from %s to %s\n' "$target" "$current" "$SOURCE_DIGEST" >&2
    exit 1
  fi
  docker buildx imagetools create --prefer-index=false --tag "$target" "$SOURCE"
}

promote_one "${GITLAB_IMAGE}:${LTS_TAG}"
promote_one "${GHCR_IMAGE}:${LTS_TAG}"

gitlab_digest="$(digest_of "${GITLAB_IMAGE}:${LTS_TAG}")"
ghcr_digest="$(digest_of "${GHCR_IMAGE}:${LTS_TAG}")"
if ! target_matches_source "${GITLAB_IMAGE}:${LTS_TAG}" "$gitlab_digest" ||
  ! target_matches_source "${GHCR_IMAGE}:${LTS_TAG}" "$ghcr_digest"; then
  printf 'Digest mismatch after promote. gitlab=%s ghcr=%s source=%s\n' \
    "$gitlab_digest" "$ghcr_digest" "$SOURCE_DIGEST" >&2
  exit 1
fi

printf 'Verified %s in both registries. source=%s gitlab-top=%s ghcr-top=%s\n' \
  "$LTS_TAG" "$SOURCE_DIGEST" "$gitlab_digest" "$ghcr_digest"
docker logout "$GITLAB_REGISTRY" >/dev/null 2>&1 || true
docker logout ghcr.io >/dev/null 2>&1 || true
