#!/usr/bin/env bash
# Remove only the uniquely named disposable test database and roles created by setup_test_db.sh.
set -euo pipefail
if command -v sudo >/dev/null && sudo -n -u postgres true 2>/dev/null; then
  as_postgres() { sudo -n -u postgres bash -c "$1"; }
elif command -v su >/dev/null; then
  as_postgres() { su postgres -c "$1"; }
else
  echo 'sudo or su access to the postgres OS account is required.' >&2
  exit 1
fi
: "${DOOGLE_TEST_DB:?Source the setup_test_db.sh exports first}"
: "${DOOGLE_TEST_API_ROLE:?Source the setup_test_db.sh exports first}"
: "${DOOGLE_TEST_ADMIN_ROLE:?Source the setup_test_db.sh exports first}"
[[ "$DOOGLE_TEST_DB" =~ ^doogle_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected test database name.' >&2; exit 1; }
[[ "$DOOGLE_TEST_API_ROLE" =~ ^doogle_api_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected API role name.' >&2; exit 1; }
[[ "$DOOGLE_TEST_ADMIN_ROLE" =~ ^doogle_admin_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected admin role name.' >&2; exit 1; }
as_postgres "dropdb --if-exists '$DOOGLE_TEST_DB'"
as_postgres "psql -v ON_ERROR_STOP=1 -q -d postgres -c \"DROP ROLE IF EXISTS $DOOGLE_TEST_API_ROLE\" -c \"DROP ROLE IF EXISTS $DOOGLE_TEST_ADMIN_ROLE\""
unset TEST_DATABASE_URL TEST_ADMIN_DATABASE_URL DOOGLE_TEST_DB DOOGLE_TEST_API_ROLE DOOGLE_TEST_ADMIN_ROLE
echo 'Disposable Doogle test database and roles removed.'
