#!/usr/bin/env bash
# Schema slice for the two guarded lifecycle tests. No existing databases.
set -euo pipefail
umask 077
bin=/usr/lib/postgresql/16/bin
x=$(mktemp -d /tmp/zb-life16-XXXXXXXX)
trap '"$bin/pg_ctl" -D "$x/cluster" stop -m fast >/dev/null 2>&1 || true; rm -rf -- "$x"' EXIT
export PGHOST="$x" PGUSER=postgres PGPORT=56773 PGDATABASE=zhiban_lifecycle_test
"$bin/initdb" --no-locale -U postgres -E UTF8 -D "$x/cluster" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/cluster" -o "-h '' -k $x -p 56773" -l "$x/log" start >/dev/null
"$bin/createdb" "$PGDATABASE"
"$bin/psql" -Xq -v ON_ERROR_STOP=1 <<'SQL'
CREATE SCHEMA zhiban_identity;
CREATE SCHEMA zhiban_academic;
SET search_path TO zhiban_academic;
CREATE TABLE commands(tenant_id uuid,command_key text);
CREATE TABLE offerings AS SELECT gen_random_uuid() tenant_id,'01922222-1111-7111-8111-111111111111'::uuid course_id,'01922222-1111-7111-8111-111111111112'::uuid term_id,'01922222-1111-7111-8111-111111111113'::uuid class_id;
CREATE TABLE zhiban_identity.memberships AS SELECT tenant_id,gen_random_uuid() membership_id FROM offerings;
CREATE TABLE terms AS SELECT tenant_id,term_id id,true active FROM offerings;
CREATE TABLE courses AS SELECT tenant_id,course_id id,'PUBLISHED'::text status FROM offerings;
CREATE TABLE classes AS SELECT tenant_id,class_id id,true active FROM offerings;
SQL
ZHIBAN_LIFECYCLE_TEST_DATABASE=$PGDATABASE ZHIBAN_LIFECYCLE_TEST_SOCKET=$x node_modules/.bin/vitest run tests/zhiban/academic/lifecycle-pg.test.ts
