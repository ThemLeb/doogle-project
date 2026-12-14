#!/usr/bin/env bash
# Create a uniquely named disposable test database and temporary roles.
# Does not drop an existing database or change any shared PostgreSQL password.
set -euo pipefail

command -v su >/dev/null || { echo 'This helper is intended for WSL/Linux with the postgres OS account.' >&2; exit 1; }
command -v psql >/dev/null || { echo 'psql is required.' >&2; exit 1; }
command -v openssl >/dev/null || { echo 'openssl is required to generate temporary test credentials.' >&2; exit 1; }

suffix="$(date -u +%Y%m%d%H%M%S)_$$"
db="doogle_test_${suffix}"
api_role="doogle_api_test_${suffix}"
admin_role="doogle_admin_test_${suffix}"
system_role="doogle_system_test_${suffix}"
provision_role="doogle_provision_test_${suffix}"
api_password="$(openssl rand -hex 24)"
admin_password="$(openssl rand -hex 24)"
system_password="$(openssl rand -hex 24)"
provision_password="$(openssl rand -hex 24)"
root="$(cd "$(dirname "$0")/../.." && pwd)"

su postgres -c "createdb '$db'"
for f in "$root"/database/migrations/*.sql "$root"/database/seeds/*.sql; do
  su postgres -c "psql -v ON_ERROR_STOP=1 -q -d '$db' -f '$f'"
done
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"CREATE ROLE $api_role LOGIN PASSWORD '$api_password' IN ROLE doogle_app\""
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"CREATE ROLE $admin_role LOGIN BYPASSRLS PASSWORD '$admin_password' IN ROLE doogle_app\""
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"CREATE ROLE $system_role LOGIN PASSWORD '$system_password' IN ROLE doogle_app, doogle_system\""
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"CREATE ROLE $provision_role LOGIN PASSWORD '$provision_password' IN ROLE doogle_admin_provisioner\""
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d '$db' -c \"GRANT ALL ON ALL TABLES IN SCHEMA public TO $admin_role; GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO $admin_role\""

cat <<EOF
export TEST_DATABASE_URL='postgresql://$api_role:$api_password@localhost:5432/$db'
export TEST_ADMIN_DATABASE_URL='postgresql://$admin_role:$admin_password@localhost:5432/$db'
export TEST_SYSTEM_DATABASE_URL='postgresql://$system_role:$system_password@localhost:5432/$db'
export TEST_PROVISIONING_DATABASE_URL='postgresql://$provision_role:$provision_password@localhost:5432/$db'
export DOOGLE_TEST_DB='$db'
export DOOGLE_TEST_API_ROLE='$api_role'
export DOOGLE_TEST_ADMIN_ROLE='$admin_role'
export DOOGLE_TEST_SYSTEM_ROLE='$system_role'
export DOOGLE_TEST_PROVISION_ROLE='$provision_role'
EOF
echo 'A disposable test database and roles were created. After tests, run: ./tests/cleanup_test_db.sh' >&2
