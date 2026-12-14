#!/usr/bin/env bash
# Run backend tests only against a newly created disposable PostgreSQL database.
set -euo pipefail
cd "$(dirname "$0")/.."
source <(bash ./tests/setup_test_db.sh)
: "${TEST_DATABASE_URL:?test API database URL missing}"
: "${TEST_SYSTEM_DATABASE_URL:?test system database URL missing}"
trap 'bash ./tests/cleanup_test_db.sh' EXIT
npm run typecheck
npm test
