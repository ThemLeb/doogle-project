-- Run once as a superuser. Choose a strong password; do not reuse this one.
CREATE ROLE doogle_api LOGIN PASSWORD 'change-me' IN ROLE doogle_app;
