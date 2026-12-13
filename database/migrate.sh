#!/usr/bin/env bash
# Usage: DATABASE_URL=postgres://user:pass@host:5432/doogle ./migrate.sh [--with-tests]
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL (use a role that can CREATE EXTENSION / CREATE ROLE)}"
for f in migrations/*.sql seeds/*.sql; do echo "Applying $f"; psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"; done
if [[ "${1:-}" == "--with-tests" ]]; then psql "$DATABASE_URL" -q -f tests/smoke_test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR'; fi
