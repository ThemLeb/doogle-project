#!/usr/bin/env bash
# Create a uniquely named disposable test database and temporary roles.
# Does not drop an existing database or change any shared PostgreSQL password.
set -euo pipefail

if command -v sudo >/dev/null && sudo -n -u postgres true 2>/dev/null; then
  as_postgres() { sudo -n -u postgres bash -c "$1"; }
elif command -v su >/dev/null; then
  as_postgres() { su postgres -c "$1"; }
else
  echo 'sudo or su access to the postgres OS account is required.' >&2
  exit 1
fi
command -v psql >/dev/null || { echo 'psql is required.' >&2; exit 1; }
command -v openssl >/dev/null || { echo 'openssl is required to generate temporary test credentials.' >&2; exit 1; }

suffix="$(date -u +%Y%m%d%H%M%S)_$$"
db="doogle_test_${suffix}"
api_role="doogle_api_test_${suffix}"
admin_role="doogle_admin_test_${suffix}"
api_password="$(openssl rand -hex 24)"
admin_password="$(openssl rand -hex 24)"
root="$(cd "$(dirname "$0")/../.." && pwd)"

as_postgres "createdb '$db'"
for f in "$root"/database/migrations/*.sql "$root"/database/seeds/*.sql; do
  cat "$f" | as_postgres "psql -v ON_ERROR_STOP=1 -q -d '$db' -f -"
done
as_postgres "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"CREATE ROLE $api_role LOGIN PASSWORD '$api_password' IN ROLE doogle_app\""
as_postgres "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"CREATE ROLE $admin_role LOGIN BYPASSRLS PASSWORD '$admin_password' IN ROLE doogle_app\""

cat <<EOF
export TEST_DATABASE_URL='postgresql://$api_role:$api_password@localhost:5432/$db'
export TEST_ADMIN_DATABASE_URL='postgresql://$admin_role:$admin_password@localhost:5432/$db'
export DOOGLE_TEST_DB='$db'
export DOOGLE_TEST_API_ROLE='$api_role'
export DOOGLE_TEST_ADMIN_ROLE='$admin_role'
EOF
echo 'A disposable test database and roles were created. After tests, run: ./tests/cleanup_test_db.sh' >&2
