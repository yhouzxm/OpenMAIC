set -eu
bin=/usr/lib/postgresql/16/bin
x=$(mktemp -d /tmp/zb-template16-XXXXXX)
export PGHOST=$x PGPORT=56570 PGDATABASE=postgres
"$bin/initdb" --no-locale -E UTF8 -D "$x/root" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/root" -o "-h '' -k $x -p $PGPORT" -l "$x/log" start >/dev/null
trap '"$bin/pg_ctl" -D "$x/root" stop -m fast >/dev/null; rm -rf "$x"' EXIT
node_modules/.bin/esbuild --bundle --platform=node --packages=external --format=esm --loader=ts <<'TS' | node --input-type=module
import {Client} from 'pg';
import {v7 as id} from 'uuid';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {remainingContentSlots} from './lib/zhiban/infrastructure/content/visibility';
import {teachingAssets} from './lib/zhiban/infrastructure/workspace/postgres/assets';
(async()=>{
const c=new Client();await c.connect();
try{
const [tenantId,teacher,tutor,course,term,source,target,material,chapter,unit]=Array.from({length:10},()=>id());
assert.equal((await c.query('SHOW server_version_num')).rows[0].server_version_num.slice(0,2),'16');
await c.query(`CREATE ROLE zhiban_identity_owner; CREATE ROLE zhiban_academic_runtime; CREATE ROLE zhiban_bridge_runtime;
CREATE SCHEMA zhiban_identity;
CREATE FUNCTION zhiban_identity.current_tenant_id() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('app.tenant_id')::uuid $$;
CREATE TABLE zhiban_identity.memberships(tenant_id uuid,membership_id uuid,PRIMARY KEY(tenant_id,membership_id));
CREATE SCHEMA zhiban_academic;
CREATE TABLE zhiban_academic.offerings(tenant_id uuid,id uuid,course_id uuid,name text,status text,term_id uuid,code text,PRIMARY KEY(tenant_id,id));
CREATE TABLE zhiban_academic.courses(tenant_id uuid,id uuid,owner_membership_id uuid,status text);
CREATE TABLE zhiban_academic.terms(tenant_id uuid,id uuid,name text);
CREATE TABLE zhiban_academic.assignments(tenant_id uuid,id uuid,offering_id uuid,membership_id uuid,status text,valid_from bigint,valid_until bigint);
CREATE TABLE zhiban_academic.commands(tenant_id uuid,command_key text,actor_id uuid,payload_digest text,completed_at bigint);
CREATE TABLE zhiban_academic.audit_events(tenant_id uuid,id uuid,actor_id uuid,command_key text,event_type text,occurred_at bigint,facts jsonb);
INSERT INTO zhiban_identity.memberships VALUES('${tenantId}','${teacher}'),('${tenantId}','${tutor}');
INSERT INTO zhiban_academic.courses VALUES('${tenantId}','${course}','${teacher}','PUBLISHED');
INSERT INTO zhiban_academic.offerings VALUES('${tenantId}','${source}','${course}','A','OPEN','${term}','1'),('${tenantId}','${target}','${course}','B','OPEN','${term}','2');
INSERT INTO zhiban_academic.terms VALUES('${tenantId}','${term}','semester');
INSERT INTO zhiban_academic.assignments VALUES('${tenantId}','${id()}','${source}','${tutor}','ACTIVE',0,NULL);
GRANT USAGE ON SCHEMA zhiban_identity TO zhiban_academic_runtime,zhiban_bridge_runtime;
GRANT USAGE ON SCHEMA zhiban_academic TO zhiban_academic_runtime;
GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA zhiban_academic TO zhiban_academic_runtime;
SET app.tenant_id='${tenantId}';`);
for(const f of ['curriculum/0001_curriculum','curriculum/0002_teaching_templates','material/0001_material','material/0002_resource_formats','material/0003_fixed_payload']){
const [part,name]=f.split('/');
await c.query(readFileSync('lib/zhiban/infrastructure/'+part+'/postgres/migrations/'+name+'.sql','utf8'));
}
await c.query(`SET ROLE zhiban_academic_runtime; BEGIN;
INSERT INTO zhiban_material.resources(tenant_id,id,offering_id,created_by,source_revision) VALUES('${tenantId}','${material}','${source}','${teacher}',1);
INSERT INTO zhiban_material.versions VALUES('${tenantId}','${material}',1,'A','guide.md','text/markdown','abc',repeat('a',64),'abc','fixture','fixture',100);
UPDATE zhiban_material.resources SET published_revision=1,publication_no=1;
COMMIT;`);
const data=[{id:chapter,title:'Guide',units:[{id:unit,target:material,kind:'MATERIAL',title:'A'}]}];
await c.query("INSERT INTO zhiban_curriculum.outlines(tenant_id,offering_id,published,publication_no,updated_at) VALUES($1,$2,$3,1,1)",[tenantId,source,JSON.stringify(data)]);
const prof={tenantId,membershipId:teacher,now:10,grants:[{roleCode:'TEACHER',validFrom:0,validUntil:null,scopeKind:'COURSE',scopeId:course}]};
const run=async(x,a=prof)=>{
await c.query('BEGIN');
try{const r=await teachingAssets(c,c,a,{},x);await c.query('COMMIT');return r}
catch(e){await c.query('ROLLBACK');throw e}
};
const choose={target:source,source,scope:'UNIT',selection:unit,publication:1};
await assert.rejects(run({...choose,action:'INSPECT'},{...prof,membershipId:tutor}),/FORBIDDEN/);
const {fingerprint}=await run({...choose,action:'INSPECT'});
const {id:template}=await run({...choose,action:'SAVE',fingerprint});
const plan=await run({action:'PREVIEW',template,target});
const command={action:'IMPORT',template,target,fingerprint,revision:plan.revision,key:id(),destination:null};
const result=await run(command);
assert.deepEqual(await run(command),result);
assert.equal((await c.query("SELECT count(*) AS n FROM zhiban_material.versions WHERE bytes IS NOT NULL")).rows[0].n,'1');
assert.equal((await c.query("SELECT bytes FROM zhiban_material.resolved_versions WHERE resource_id=$1",[result.items[0].id])).rows[0].bytes.toString(),'abc');
console.log('PG16 PASS actual migrations, tutor refusal, single attachment import, replay, one shared payload');
await c.query('UPDATE zhiban_material.resources SET archived=true WHERE id=$1',[material]);
await assert.rejects(run({action:'PREVIEW',template,target}),/CONFLICT/);
assert.equal((await c.query("SELECT bytes FROM zhiban_material.resolved_versions WHERE resource_id=$1",[result.items[0].id])).rows[0].bytes.toString(),'abc');
await c.query(`SET app.tenant_id='${id()}'`);
for(const table of ['zhiban_curriculum.teaching_templates','zhiban_curriculum.template_imports','zhiban_material.resolved_versions'])assert.equal((await c.query('SELECT * FROM '+table)).rowCount,0);
await c.query('RESET ROLE;SET ROLE zhiban_bridge_runtime');
await assert.rejects(c.query('SELECT * FROM zhiban_curriculum.teaching_templates'),e=>e.code==='42501');
await assert.rejects(c.query('INSERT INTO zhiban_curriculum.template_releases DEFAULT VALUES'),e=>e.code==='42501');
console.log('PG16 PASS archive prevents new imports, fixed payload survives, cross-tenant filtering, bridge denied library and release write');
await c.query('RESET ROLE');
await c.query(`CREATE SCHEMA zhiban_content;
CREATE TABLE zhiban_content.resources(tenant_id uuid,offering_id uuid,id uuid);
GRANT USAGE ON SCHEMA zhiban_content TO zhiban_bridge_runtime;
GRANT SELECT ON zhiban_content.resources TO zhiban_bridge_runtime;`);
await c.query("INSERT INTO zhiban_content.resources SELECT $1,$2,gen_random_uuid() FROM generate_series(1,100)",[tenantId,target]);
const other=new Client();await other.connect();
try{
  await c.query(`SET app.tenant_id='${tenantId}'; SET ROLE zhiban_bridge_runtime; BEGIN`);
  assert.equal(await remainingContentSlots(c,tenantId,target),0);
  await other.query(`SET app.tenant_id='${tenantId}'; SET ROLE zhiban_bridge_runtime; SET lock_timeout='200ms'`);
  await assert.rejects(remainingContentSlots(other,tenantId,target),e=>e.code==='55P03');
  assert.equal(await remainingContentSlots(other,tenantId,source),100);
  await c.query('ROLLBACK');
  assert.equal(await remainingContentSlots(other,tenantId,target),0);
  console.log('PG16 PASS full content capacity, conflicting class lock and independent offering');
}finally{await other.end()}
}finally{await c.end()}
})()
TS
