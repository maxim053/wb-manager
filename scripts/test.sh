#!/bin/sh
set -eu
# Dedicated ephemeral database: never resets the application database.
docker compose exec -T postgres dropdb --if-exists -U wb manager_wb_test
docker compose exec -T postgres createdb -U wb manager_wb_test
# Test uploads stay in the disposable container, outside application volumes.
docker compose run --rm --no-deps --user root -e CRON_ENABLED=false -e MOCK_WB=true -e AB_UPLOAD_DIR=/tmp/manager-wb-test/ab -e CARD_COMPARE_UPLOAD_DIR=/tmp/manager-wb-test/compare -e DATABASE_URL=postgresql://wb:wb_local_password@postgres:5432/manager_wb_test api npm test
