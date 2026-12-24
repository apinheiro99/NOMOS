#!/usr/bin/env bash
# For the branch staging: exit 0 only when a push pipeline of this same commit already succeeded. Any doubt => run everything.
set -euo pipefail
ca=()
[ -z "${CI_SERVER_TLS_CA_FILE:-}" ] || ca=(--cacert "$CI_SERVER_TLS_CA_FILE")
json=$(curl -q --fail --silent --show-error --max-time 30 "${ca[@]}" --header "JOB-TOKEN: ${CI_JOB_TOKEN:?}" \
  "${CI_API_V4_URL:?}/projects/${CI_PROJECT_ID:?}/pipelines?sha=${CI_COMMIT_SHA:?}&source=push&status=success&per_page=1")
id=$(node -e 'const [p] = JSON.parse(process.argv[1]); if (!Number.isInteger(p?.id)) process.exit(1); process.stdout.write(String(p.id))' "$json") ||
  { echo "Full validation required: no successful push pipeline for this commit" >&2; exit 1; }
printf 'REUSE_VALIDATION=true\nREUSE_SOURCE_PIPELINE_ID=%s\n' "$id" >ci-reuse.env
echo "Reusing validation of pipeline $id: same commit."
