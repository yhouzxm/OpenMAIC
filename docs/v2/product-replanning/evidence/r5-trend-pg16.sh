#!/usr/bin/env bash
# Synthetic read-only projection boundary test. No writes into the application schema.
set -euo pipefail
bin=/usr/lib/postgresql/16/bin
x=$(mktemp -d /tmp/zb-trend-XXXXXX)
export PGHOST=$x PGPORT=56573 PGDATABASE=postgres PGUSER=$(id -un)
"$bin/initdb" --no-locale -E UTF8 -D "$x/root" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/root" -o "-h '' -k $x -p $PGPORT" -l "$x/log" start >/dev/null
trap '"$bin/pg_ctl" -D "$x/root" stop -m fast >/dev/null; rm -rf "$x"' EXIT
node_modules/.bin/esbuild --bundle --platform=node --packages=external --format=esm --loader=ts <<'TS' | node --input-type=module
import {Client} from 'pg';
import assert from 'node:assert/strict';
import {PblSupportPg} from './lib/zhiban/infrastructure/pbl/postgres/support';
const c=new Client();await c.connect();
try{
 const t=Date.now()-5000;
 await c.query(`CREATE SCHEMA zhiban_pbl;
 CREATE TABLE zhiban_pbl.events(tenant_id int, offering_id int, created_at bigint, action text, facts jsonb);
 CREATE TABLE zhiban_pbl.versions(tenant_id int,project_id int,version int,deadline_at bigint);
 CREATE TABLE zhiban_pbl.submissions(tenant_id int,offering_id int,project_id int,project_version int,submitted_at bigint);
 INSERT INTO zhiban_pbl.events VALUES (1,1,${t},'REQUEST_SUPPORT','{}'),(2,1,${t},'REQUEST_SUPPORT','{}');
 INSERT INTO zhiban_pbl.versions VALUES (1,1,1,${t}),(1,1,2,NULL),(2,1,1,1);
 INSERT INTO zhiban_pbl.submissions VALUES (1,1,1,1,${t+1}),(1,1,1,1,${t}),(1,1,1,2,${t+2}),(1,2,1,1,${t+3}),(2,1,1,1,${t+1}),(1,1,1,1,1);`);
 const {rows}=await new PblSupportPg(c).classTrend({tenantId:1},1);
 for(const [k,n] of Object.entries({requests:1,late:1,resumed:0,reviewed:0}))
   assert.equal(rows.reduce((a,r)=>a+r[k],0),n);
 console.log('PASS PG16 trend SQL only: one late group work, distinct request, deadline equality, pinned version, null deadline, window, offering and tenant');
}finally{await c.end()}
TS
