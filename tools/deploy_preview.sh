#!/bin/bash
# Publishes this working tree (uncommitted changes included) to the PREVIEW project nomad-library-preview,
# which has its own database (nomad-library-preview: no real accounts) and its own AUTH_SECRET, so nothing there
# can touch or sign in as a real user. https://library-preview.nomadovernormal.com
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
rsync -a --exclude node_modules --exclude .git --exclude output --exclude notes ./ "$T/"
sed -i '' -e 's/^name = "nomad-library"/name = "nomad-library-preview"/' \
  -e 's/database_name = "nomad-library"/database_name = "nomad-library-preview"/' \
  -e 's/database_id = ".*"/database_id = "2bfb80fa-4c6d-4879-98a4-0391a751401c"/' "$T/wrangler.toml"
grep -q nomad-library-preview "$T/wrangler.toml"
cd "$T" && npm ci --silent --omit=dev
CLOUDFLARE_ACCOUNT_ID=b2e213e3c7454d17fdfaf60ecde63e27 npx --yes wrangler@4.45.0 pages deploy public \
  --project-name nomad-library-preview --branch main --commit-dirty=true
