-- Run once as a superuser. Choose a strong password; do not reuse this one.
CREATE ROLE doogle_api LOGIN PASSWORD 'change-me' IN ROLE doogle_app;
-- Run after migrations create doogle_system. Use a different random password
-- from doogle_api; store it only in SYSTEM_DATABASE_URL/local secret storage.
CREATE ROLE doogle_system_api LOGIN PASSWORD 'change-me-too' IN ROLE doogle_system;
