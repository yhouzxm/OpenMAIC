set -eu
export MAJOR=16; bin=/usr/lib/postgresql/16/bin
x=$(mktemp -d /tmp/zb-cooperation-XXXXXX)
export PGHOST=$x PGPORT=56573 PGDATABASE=postgres
"$bin/initdb" --no-locale -E UTF8 -D "$x/root" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/root" -o "-h '' -k $x -p $PGPORT" -l "$x/log" start >/dev/null
trap '"$bin/pg_ctl" -D "$x/root" stop -m fast >/dev/null; rm -rf "$x"' EXIT
node_modules/.bin/esbuild --bundle --platform=node --packages=external --format=esm --loader=ts <<'TS' | node --input-type=module
import {Client} from 'pg';
import {v7 as id} from 'uuid';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {PblPgTransaction} from "./lib/zhiban/infrastructure/pbl/postgres/transaction";import {pblCommand} from "./lib/zhiban/domain/pbl/model";import {projectExample} from "./tests/zhiban/pbl/fixtures";
(async()=>{
const c=new Client();await c.connect();
try{
const learner=id(),peer=id(),quiz=id();
const [tenantId,teacher,tutor,course,term,source,target,material,chapter,unit]=Array.from({length:10},()=>id());
assert.equal((await c.query('SHOW server_version_num')).rows[0].server_version_num.slice(0,2),process.env.MAJOR);
await c.query(`CREATE ROLE zhiban_identity_owner; CREATE ROLE zhiban_academic_runtime; CREATE ROLE zhiban_bridge_runtime;
CREATE ROLE zhiban_auth_runtime;CREATE ROLE zhiban_control_runtime;CREATE ROLE zhiban_runtime;CREATE SCHEMA zhiban_identity;
CREATE FUNCTION zhiban_identity.current_tenant_id() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('app.tenant_id')::uuid $$;
CREATE TABLE zhiban_identity.memberships(tenant_id uuid,membership_id uuid,PRIMARY KEY(tenant_id,membership_id));
CREATE SCHEMA zhiban_academic;
CREATE TABLE zhiban_academic.offerings(tenant_id uuid,id uuid,course_id uuid,name text,status text,term_id uuid,code text,PRIMARY KEY(tenant_id,id));
CREATE TABLE zhiban_academic.courses(tenant_id uuid,id uuid,owner_membership_id uuid,status text);
CREATE TABLE zhiban_academic.terms(tenant_id uuid,id uuid,name text);
CREATE TABLE zhiban_academic.people(tenant_id uuid,membership_id uuid,display_name text); CREATE TABLE zhiban_academic.assignments(tenant_id uuid,id uuid,offering_id uuid,membership_id uuid,status text,valid_from bigint,valid_until bigint);
INSERT INTO zhiban_identity.memberships VALUES('${tenantId}','${teacher}'),('${tenantId}','${tutor}');
INSERT INTO zhiban_academic.courses VALUES('${tenantId}','${course}','${teacher}','PUBLISHED');
INSERT INTO zhiban_academic.offerings VALUES('${tenantId}','${source}','${course}','A','OPEN','${term}','1'),('${tenantId}','${target}','${course}','B','OPEN','${term}','2');
INSERT INTO zhiban_academic.terms VALUES('${tenantId}','${term}','semester');
INSERT INTO zhiban_academic.assignments VALUES('${tenantId}','${id()}','${source}','${tutor}','ACTIVE',0,NULL);
GRANT USAGE ON SCHEMA zhiban_identity TO zhiban_academic_runtime,zhiban_bridge_runtime;
GRANT USAGE ON SCHEMA zhiban_academic TO zhiban_academic_runtime;
CREATE TABLE zhiban_academic.enrollments(tenant_id uuid,id uuid,offering_id uuid,membership_id uuid,valid_from bigint,valid_until bigint,status text,PRIMARY KEY(tenant_id,id,offering_id,membership_id));
GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA zhiban_academic TO zhiban_academic_runtime;
INSERT INTO zhiban_identity.memberships VALUES('${tenantId}','${learner}'),('${tenantId}','${peer}');
INSERT INTO zhiban_academic.enrollments VALUES('${tenantId}','${id()}','${source}','${learner}',1,NULL,'ACTIVE'),('${tenantId}','${id()}','${source}','${peer}',1,NULL,'ACTIVE');
SET app.tenant_id='${tenantId}';`);
await c.query(readFileSync('lib/zhiban/infrastructure/pbl/postgres/migrations/0001_pbl.sql','utf8'));
await c.query("SET ROLE zhiban_academic_runtime");
const db=new PblPgTransaction(c,async m=>assert([learner,peer].includes(m)));
const prof={tenantId,membershipId:teacher,now:Date.now(),grants:[{roleCode:'TEACHER',validFrom:0,validUntil:null,scopeKind:'COURSE',scopeId:course}]};
const a={...prof,membershipId:learner,grants:[{roleCode:'STUDENT',validFrom:0,validUntil:null,scopeKind:'SELF',scopeId:null}]},b={...a,membershipId:peer};
const send=async(who,cmd,to=source,key=id())=>{
 await c.query('BEGIN');
 try{const r=await db.execute(who,to,pblCommand(cmd),key);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}
};
const project=await send(prof,{type:'CREATE_PROJECT',design:projectExample(),deadlineAt:null,allowResubmit:true});
const release=await send(prof,{type:'PUBLISH_PROJECT',id:project.id,revision:project.revision});
const copy={type:'COPY_PROJECT',source,project:project.id,version:release.version};
await send(prof,copy,target);
await assert.rejects(()=>send({...prof,membershipId:tutor},copy,target),e=>e.code==='FORBIDDEN');
const g=await send(prof,{type:'CREATE_GROUP',name:'协作组',projectId:project.id,members:[learner,peer]});
const claim={type:'PROJECT_STEP',action:'CLAIM',id:g.id,revision:g.revision,task:'task-1',note:'接班'};
const key=id();
const r=await send(a,claim,source,key);
assert.deepEqual(await send(a,claim,source,key),r);
await assert.rejects(()=>send(b,claim),e=>e.code==='CONFLICT');
await assert.rejects(()=>send(b,{...claim,revision:r.revision}),e=>e.code==='CONFLICT');
await assert.rejects(()=>send(prof,claim),e=>e.code==='FORBIDDEN');
const work=await send(a,{type:'SAVE_WORK',id:g.id,revision:r.revision,work:{answers:{'task-1':'复核数据'},reflection:''}});
await send(a,{...claim,revision:work.revision,action:'HANDOFF',basis:'模拟读数',contribution:'提出假设',next:'复核',issues:'编号',level:'独立尝试'});
const read=async actor=>db.read(actor,source,{kind:'HANDOFF',group:g.id,after:null});
const page=await read(b);
const accept={...claim,action:'ACCEPT',revision:page.revision,parent:page.rows[0].id};
await assert.rejects(()=>send(a,accept),e=>e.code==='FORBIDDEN');
await send(b,accept);
assert.equal((await read(prof)).rows[0].facts.action,'ACCEPT');
assert.equal((await c.query('SELECT * FROM zhiban_pbl.confirmations')).rowCount,0);
const support=who=>db.read(who,source,{kind:'SUPPORT',group:g.id,after:null});
const request=await send(a,{type:'REQUEST_SUPPORT',id:g.id,milestone:'investigate',moment:'START',difficulty:'怎样区分观察和推断',confidence:'UNSURE',preference:'TEACHER'});
const ref=(await support(prof)).rows[0].facts.taskRef;
assert.equal(ref.action,'HANDOFF');
assert.equal(ref.id,page.rows[0].id);
assert.equal(ref.level,'独立尝试');
assert.equal(ref.strategy,'adult-pbl-v1');
assert(!('note' in ref));
assert.equal((await support(b)).rows.length,0);
const link={id:g.id,request:request.id};
await send(prof,{...link,type:'REPLY_SUPPORT',revision:'1',message:'请列出原始观察。'});
const self={...link,type:'CHECK_SUPPORT',revision:'2',outcome:'RESUMED',message:'可以继续补充对照。'};
await assert.rejects(()=>send(b,self),e=>e.code==='FORBIDDEN');
await send(a,self);
const review={...link,type:'REVIEW_SUPPORT',revision:'3',outcome:'CONFIRMED',message:'新稿包含两组观察。'};
await assert.rejects(()=>send(prof,review),e=>e.code==='INVALID_STATE');
const revision=(await read(a)).revision;
const updated=await send(a,{type:'SAVE_WORK',id:g.id,revision,work:{answers:{'task-1':'原始观察','task-2':'对照推断'},reflection:'列出两组观察'}});
for(const actor of [a,b])await send(actor,{type:'CONFIRM_WORK',id:g.id,revision:updated.revision});
const submitted=await send(a,{type:'SUBMIT_GROUP',id:g.id,revision:updated.revision});
await send(prof,review);
const reviewed=(await support(a)).rows[0];
assert.equal(reviewed.history.at(-1).reviewedSubmission,submitted.id);
assert.deepEqual(reviewed.facts.taskRef,ref);
console.log('PASS PG16 scoped handover to support, non-disclosure, self-report, no premature review, subsequent work and teacher review');
await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN' WHERE membership_id=$1",[peer]);
await assert.rejects(()=>read(b),e=>e.code==='FORBIDDEN');
await c.query("SET app.tenant_id='"+id()+"'");
assert.equal((await c.query('SELECT * FROM zhiban_pbl.events')).rowCount,0);
console.log('PASS PG16 scoped course author, group ownership, replay, CAS, handoff and accept, no proxy confirmation, withdrawal and tenant RLS');
}finally{await c.end()}
})();
TS
