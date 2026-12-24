#!/usr/bin/env bash
# build-pages.sh: the build that is published, with the public address set. pages.yml publishes its output and ci.yml runs
# it on every pull request, so a pull request fails where the publishing would.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
bash scripts/build-api-docs.sh
DOCS_SITE_URL=https://curaos-docs.abualruz.com/ bash scripts/build-external.sh --api-dir .build-workspace/api
bash scripts/offline-smoke.sh
