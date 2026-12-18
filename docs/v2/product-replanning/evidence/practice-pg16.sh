set -eu
# Optional: pass 18 with the PG18 runtime environment to exercise dump and rollback.
export MAJOR=${1:-16}
case "$MAJOR" in
 16) bin=/usr/lib/postgresql/16/bin ;;
 18) bin=${ZHIBAN_PG18_BIN:?} ;;
 *) exit 2 ;;
esac
x=$(mktemp -d /tmp/zb-practice-XXXXXX)
export PGHOST=$x PGPORT=56571 PGDATABASE=postgres
"$bin/initdb" --no-locale -E UTF8 -D "$x/root" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/root" -o "-h '' -k $x -p $PGPORT" -l "$x/log" start >/dev/null
trap '"$bin/pg_ctl" -D "$x/root" stop -m fast >/dev/null; rm -rf "$x"' EXIT
node_modules/.bin/esbuild --bundle --platform=node --packages=external --format=esm --loader=ts <<'TS' | node --input-type=module
import {execFileSync} from 'node:child_process';
import {Client} from 'pg';
import {v7 as id} from 'uuid';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {KnowledgePg} from './lib/zhiban/infrastructure/tutor/postgres/knowledge';
(async()=>{
const c=new Client();await c.connect();
try{
const learner=id(),peer=id(),quiz=id();
const [tenantId,teacher,tutor,course,term,source,target,material,chapter,unit]=Array.from({length:10},()=>id());
assert.equal((await c.query('SHOW server_version_num')).rows[0].server_version_num.slice(0,2),process.env.MAJOR);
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
CREATE SCHEMA zhiban_learner;
CREATE SCHEMA zhiban_learning;
CREATE TABLE zhiban_academic.enrollments(tenant_id uuid,id uuid,offering_id uuid,membership_id uuid,valid_from bigint,valid_until bigint,status text,PRIMARY KEY(tenant_id,id,offering_id,membership_id));
CREATE TABLE zhiban_learning.activities(tenant_id uuid,id uuid,offering_id uuid,status text,published_version int);
CREATE TABLE zhiban_learning.activity_versions(tenant_id uuid,activity_id uuid,version integer,offering_id uuid,title text,deadline_at bigint,PRIMARY KEY(tenant_id,activity_id,version,offering_id));
CREATE TABLE zhiban_learning.quiz_definitions(tenant_id uuid,activity_id uuid,mode text);
CREATE TABLE zhiban_learning.quiz_versions(tenant_id uuid,activity_id uuid,version int,content jsonb);
GRANT USAGE ON SCHEMA zhiban_learning,zhiban_learner TO zhiban_academic_runtime;
GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA zhiban_learning,zhiban_academic TO zhiban_academic_runtime;
INSERT INTO zhiban_identity.memberships VALUES('${tenantId}','${learner}'),('${tenantId}','${peer}');
INSERT INTO zhiban_academic.enrollments VALUES('${tenantId}','${id()}','${source}','${learner}',1,NULL,'ACTIVE'),('${tenantId}','${id()}','${source}','${peer}',1,NULL,'ACTIVE');
INSERT INTO zhiban_learning.activities VALUES('${tenantId}','${quiz}','${source}','PUBLISHED',1);
INSERT INTO zhiban_learning.activity_versions VALUES('${tenantId}','${quiz}',1,'${source}','读数',null);
INSERT INTO zhiban_learning.quiz_definitions VALUES('${tenantId}','${quiz}','PRACTICE');
INSERT INTO zhiban_learning.quiz_versions VALUES('${tenantId}','${quiz}',1,'${JSON.stringify({questions:[1,2,3,4].map(i=>({id:'p'+i,type:'single',question:'第'+i+'题',options:[{value:'A',label:'甲'},{value:'B',label:'乙'}],answer:['A']}))})}');
SET app.tenant_id='${tenantId}';`);
for(const f of ['curriculum/0001_curriculum','curriculum/0002_teaching_templates','material/0001_material','material/0002_resource_formats','material/0003_fixed_payload','tutor/0003_knowledge','learner/0004_goal_practice']){
const [part,name]=f.split('/');
if(part==='learner' && process.env.MAJOR==='18'){
 const dir=process.env.PGHOST;
 execFileSync(process.env.ZHIBAN_PG18_BIN+'/pg_dump',['-Fc','-f',dir+'/before.dump','postgres']);
 execFileSync(process.env.ZHIBAN_PG18_BIN+'/createdb',['prior']);
 execFileSync(process.env.ZHIBAN_PG18_BIN+'/pg_restore',['--exit-on-error','-d','prior',dir+'/before.dump']);
}
await c.query(readFileSync('lib/zhiban/infrastructure/'+part+'/postgres/migrations/'+name+'.sql','utf8'));
}
await c.query(`SET ROLE zhiban_academic_runtime; BEGIN;
INSERT INTO zhiban_material.resources(tenant_id,id,offering_id,created_by,source_revision) VALUES('${tenantId}','${material}','${source}','${teacher}',1);
INSERT INTO zhiban_material.versions VALUES('${tenantId}','${material}',1,'A','guide.md','text/markdown','abc',repeat('a',64),'abc','fixture','fixture',100);
UPDATE zhiban_material.resources SET published_revision=1,publication_no=1;
COMMIT;`);
const data=[{id:chapter,title:'Guide',studyPlan:{objective:'读数'},units:[{id:id(),kind:'ACTIVITY',target:quiz},{id:unit,target:material,kind:'MATERIAL',title:'A'}]}];
await c.query("INSERT INTO zhiban_curriculum.outlines(tenant_id,offering_id,published,publication_no,updated_at) VALUES($1,$2,$3,1,1)",[tenantId,source,JSON.stringify(data)]);
const prof={tenantId,membershipId:teacher,now:10,grants:[{roleCode:'TEACHER',validFrom:0,validUntil:null,scopeKind:'COURSE',scopeId:course}]};
const store=new KnowledgePg(c,c);
const v=await store.catalog(prof,source,'TEACHER');
assert(v.manage);assert.equal(v.refs.length,1);
const pins=[v.refs[0].pin],allowed=new Set(pins);

const list={type:'PRACTICE_PATH',mode:'STUDENT',action:'LIST'};
const link={...list,mode:'TEACHER',action:'LINK',link:0,id:quiz,version:1,pin:pins[0],enabled:true,cause:'方法步骤'};
const student={...prof,membershipId:learner,grants:[{roleCode:'STUDENT',scopeKind:'SELF',scopeId:null,validFrom:0,validUntil:null}]};
const read=async (a=student)=>(await store.practice(a,source,list,'')).paths[0];
const post=(action,value,revision,key=id())=>store.practice(student,source,{...list,action,value,revision,id:quiz,version:1,pin:pins[0],link:1},key);
await assert.rejects(()=>store.practice({...prof,membershipId:tutor},source,link,id()),e=>e.code==='FORBIDDEN');
assert.equal(await read(),undefined);
await store.practice(prof,source,link,id());
const k=id();await post('ANSWER',1,0,k);await post('ANSWER',1,0,k);
assert.equal((await read()).revision,1);
assert.equal((await read({...student,membershipId:peer})).revision,0);
await assert.rejects(()=>post('ANSWER',0,1),e=>e.code==='CONFLICT');
await post('CORRECT','暂不能确认',1);
await post('ANSWER',0,2);await post('ANSWER',1,3);
await post('SCHEDULE',60000,4);
assert.equal((await read()).question,null);
await post('PAUSE',true,5);
student.now=60001;
assert.equal((await read()).question,null);
await post('PAUSE',false,6);
assert.equal((await read()).question.text,'第4题');
await post('ANSWER',0,7);
assert.match((await read()).summary.status,/仍需复核/);
await post('RESTART',null,8);
assert.equal((await read()).summary.stage,0);
await c.query("UPDATE zhiban_learning.quiz_definitions SET mode='EXAM'");
assert.equal(await read(),undefined);
await c.query("UPDATE zhiban_learning.quiz_definitions SET mode='PRACTICE'");
await store.practice(prof,source,{...link,link:1,enabled:false},id());
assert.equal(await read(),undefined);
await assert.rejects(()=>post('ANSWER',1,9),e=>e.code==='CONFLICT');
await assert.rejects(()=>c.query("UPDATE zhiban_learner.goal_evidence SET revision=100"),e=>e.code==='42501');
await c.query("SET app.tenant_id='"+id()+"'");
assert.equal((await c.query('SELECT * FROM zhiban_learner.goal_evidence')).rowCount,0);
if(process.env.MAJOR==='18'){
const prior=new Client({database:'prior'});await prior.connect();
try{
 const test=(await prior.query("SELECT to_regclass('zhiban_learner.goal_links') AS old,count(*) AS total FROM zhiban_academic.enrollments")).rows[0];
 assert.equal(test.old,null);assert.equal(test.total,'2');
 await prior.query('BEGIN');
 await prior.query(readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0004_goal_practice.sql','utf8'));
 await prior.query('ROLLBACK');
 assert.equal((await prior.query("SELECT to_regclass('zhiban_learner.goal_links') AS old")).rows[0].old,null);
 console.log('PASS PG18 isolated pre-migration dump/restore, reapplication and DDL rollback');
}finally{await prior.end();}
}
console.log('PASS PG'+process.env.MAJOR+' teacher authorization, private enrollment, replay, delayed gate, pause/resume, restart, mode, unlink, history RLS');
}finally{await c.end()}
})();
TS
