set -eu
bin=/usr/lib/postgresql/16/bin
x=$(mktemp -d /tmp/zb-knowledge16-XXXXXX)
export PGHOST=$x PGPORT=56570 PGDATABASE=postgres
"$bin/initdb" --no-locale -E UTF8 -D "$x/root" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/root" -o "-h '' -k $x -p $PGPORT" -l "$x/log" start >/dev/null
trap '"$bin/pg_ctl" -D "$x/root" stop -m fast >/dev/null; rm -rf "$x"' EXIT
node_modules/.bin/esbuild --bundle --platform=node --packages=external --format=esm --loader=ts <<'TS' | node --input-type=module
import {Client} from 'pg';
import {v7 as id} from 'uuid';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {KnowledgePg} from './lib/zhiban/infrastructure/tutor/postgres/knowledge';
(async()=>{
const c=new Client();await c.connect();
try{
const [tenantId,teacher,tutor,course,term,source,target,material,chapter,unit]=Array.from({length:10},()=>id());
assert.equal((await c.query('SHOW server_version_num')).rows[0].server_version_num.slice(0,2),'16');
await c.query(`CREATE ROLE zhiban_identity_owner; CREATE ROLE zhiban_academic_runtime; CREATE ROLE zhiban_bridge_runtime;
CREATE SCHEMA zhiban_identity; CREATE SCHEMA zhiban_content; CREATE TABLE zhiban_content.resources(tenant_id uuid,offering_id uuid,id uuid,state text,active_publication_id uuid);CREATE SCHEMA zhiban_tutor;CREATE TABLE zhiban_tutor.policies(tenant_id uuid,offering_id uuid,enabled boolean,revision bigint,guidance text);GRANT USAGE ON SCHEMA zhiban_content,zhiban_tutor TO zhiban_academic_runtime;GRANT SELECT,UPDATE ON zhiban_tutor.policies,zhiban_content.resources TO zhiban_academic_runtime;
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
for(const f of ['curriculum/0001_curriculum','curriculum/0002_teaching_templates','material/0001_material','material/0002_resource_formats','material/0003_fixed_payload','tutor/0003_knowledge']){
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
const store=new KnowledgePg(c,c);
const v=await store.catalog(prof,source,'TEACHER');
assert(v.manage);assert.equal(v.refs.length,1);
const pins=[v.refs[0].pin],allowed=new Set(pins);
const draft={type:'KNOWLEDGE',mode:'TEACHER',action:'SAVE',question:'怎样记录',explanation:'核对仪表编号',topic:'交接',id:null,revision:0,pins};
const helper={...prof,membershipId:tutor};
assert.equal((await store.catalog(helper,source,'TEACHER')).manage,false);
await assert.rejects(()=>store.edit(helper,source,draft,id(),allowed),e=>e.code==='FORBIDDEN');
const key=id(),r=await store.edit(prof,source,draft,key,allowed);
assert.deepEqual(await store.edit(prof,source,draft,key,allowed),r);
const release={...draft,id:r.id,revision:1,action:'PUBLISH'};
await store.edit(prof,source,release,id(),allowed);
await assert.rejects(()=>store.edit(prof,source,release,id(),allowed));
await assert.rejects(()=>store.edit(prof,target,draft,id(),allowed));
assert.equal((await store.catalog(prof,source,'TEACHER')).published.length,1);
await c.query('UPDATE zhiban_material.resources SET archived=true WHERE id=$1',[material]);
assert.equal((await store.catalog(prof,source,'TEACHER')).refs.length,0);
await assert.rejects(()=>store.edit(prof,source,draft,id(),allowed),e=>e.code==='CONFLICT');
await assert.rejects(()=>c.query('UPDATE zhiban_tutor.knowledge_revisions SET topic=$1',['unsafe']),e=>e.code==='42501');
await c.query("SET app.tenant_id='"+id()+"'");
assert.equal((await c.query('SELECT * FROM zhiban_tutor.knowledge_revisions')).rowCount,0);
console.log("PASS PG16 scoped schema, material pins, draft replay, publish CAS, class pin rejection, tenant RLS, tutor denied, archived pin denied, history protected");
}finally{await c.end()}
})();
TS
