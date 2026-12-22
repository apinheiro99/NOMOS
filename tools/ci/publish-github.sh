#!/usr/bin/env bash
# Publishes the tested commit and its release tag to GitHub. The deploy key and the repository
# address come from protected CI/CD variables; nothing secret is tracked here.
set -euo pipefail
[ -z "${CI_SERVER_TLS_CA_FILE:-}" ] || export GIT_SSL_CAINFO="$CI_SERVER_TLS_CA_FILE"
: "${NOMOS_GITHUB_SSH_KEY_B64:?}" "${NOMOS_GITHUB_REPOSITORY:?}"
tag=${RELEASE_TAG:?release tag required}
repository=$NOMOS_GITHUB_REPOSITORY
key=$(mktemp)
trap 'rm -f "$key"' EXIT
echo "$NOMOS_GITHUB_SSH_KEY_B64" | base64 -d > "$key"
git fetch --no-tags origin "refs/tags/$tag:refs/tags/$tag"
test "$(git rev-parse "refs/tags/$tag^{commit}")" = "$CI_COMMIT_SHA" || { echo "$tag is not the tested commit" >&2; exit 1; }
chmod 600 "$key"
export GIT_SSH_COMMAND="ssh -i '$key' -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$(dirname "$0")/github-known-hosts -o GlobalKnownHostsFile=/dev/null"
observed=$(git ls-remote "$repository" refs/heads/main | cut -f1)
git push --force-with-lease="refs/heads/main:$observed" "$repository" "$CI_COMMIT_SHA:refs/heads/main"
git push "$repository" "refs/tags/$tag:refs/tags/$tag"
echo "published $tag to GitHub"
