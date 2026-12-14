#!/usr/bin/env bash
# Remove only the uniquely named disposable test database and roles created by setup_test_db.sh.
set -euo pipefail
: "${DOOGLE_TEST_DB:?Source the setup_test_db.sh exports first}"
: "${DOOGLE_TEST_API_ROLE:?Source the setup_test_db.sh exports first}"
: "${DOOGLE_TEST_ADMIN_ROLE:?Source the setup_test_db.sh exports first}"
: "${DOOGLE_TEST_SYSTEM_ROLE:?Source the setup_test_db.sh exports first}"
: "${DOOGLE_TEST_PROVISION_ROLE:?Source the setup_test_db.sh exports first}"
[[ "$DOOGLE_TEST_DB" =~ ^doogle_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected test database name.' >&2; exit 1; }
[[ "$DOOGLE_TEST_API_ROLE" =~ ^doogle_api_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected API role name.' >&2; exit 1; }
[[ "$DOOGLE_TEST_ADMIN_ROLE" =~ ^doogle_admin_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected admin role name.' >&2; exit 1; }
[[ "$DOOGLE_TEST_SYSTEM_ROLE" =~ ^doogle_system_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected system role name.' >&2; exit 1; }
[[ "$DOOGLE_TEST_PROVISION_ROLE" =~ ^doogle_provision_test_[0-9]{14}_[0-9]+$ ]] || { echo 'Refusing unexpected provisioner role name.' >&2; exit 1; }
su postgres -c "dropdb --if-exists '$DOOGLE_TEST_DB'"
su postgres -c "psql -v ON_ERROR_STOP=1 -q -d postgres -c \"DROP ROLE IF EXISTS $DOOGLE_TEST_API_ROLE\" -c \"DROP ROLE IF EXISTS $DOOGLE_TEST_ADMIN_ROLE\" -c \"DROP ROLE IF EXISTS $DOOGLE_TEST_SYSTEM_ROLE\" -c \"DROP ROLE IF EXISTS $DOOGLE_TEST_PROVISION_ROLE\""
unset TEST_DATABASE_URL TEST_ADMIN_DATABASE_URL TEST_SYSTEM_DATABASE_URL TEST_PROVISIONING_DATABASE_URL DOOGLE_TEST_DB DOOGLE_TEST_API_ROLE DOOGLE_TEST_ADMIN_ROLE DOOGLE_TEST_SYSTEM_ROLE DOOGLE_TEST_PROVISION_ROLE
echo 'Disposable Doogle test database and roles removed.'
