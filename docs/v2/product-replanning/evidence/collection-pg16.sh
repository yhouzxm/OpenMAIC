#!/usr/bin/env bash
set -euo pipefail
# Reuse the disposable knowledge fixture. Run from repository root.
python3 - <<'PY' | bash -s -- "${1:-16}"
from pathlib import Path
s=Path('docs/v2/product-replanning/evidence/practice-pg16.sh').read_text()
s=s.replace("import {KnowledgePg}", "import {priorDecision} from './lib/zhiban/infrastructure/learner/postgres/collection';import {KnowledgePg}")
s=s.replace("await c.query(`SET ROLE zhiban_academic_runtime; BEGIN;", """
await c.query(readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0005_study_collection.sql','utf8'));
await c.query(readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0006_error_review.sql','utf8'));
const attempt=id(),submission=id(),taskId=id(),otherTask=id(),secondSubmission=id(),secondAttempt=id(),otherCourse=id(),revisionId=id();
await c.query(`
CREATE SCHEMA zhiban_assessment;
CREATE TABLE zhiban_assessment.publications(tenant_id uuid,submission_id uuid,version int,feedback text);
CREATE TABLE zhiban_learning.attempts(tenant_id uuid,id uuid,activity_id uuid,offering_id uuid,activity_version int,membership_id uuid,enrollment_id uuid,started_at bigint);
CREATE TABLE zhiban_learning.submissions(tenant_id uuid,id uuid,attempt_id uuid,version int,submitted_at bigint,answer text);
ALTER TABLE zhiban_learning.activities ADD COLUMN activity_type text;
INSERT INTO zhiban_learning.activities VALUES('${tenantId}','${taskId}','${source}','PUBLISHED',1,'TEXT_RESPONSE');
INSERT INTO zhiban_learning.activity_versions VALUES('${tenantId}','${taskId}',1,'${source}','模拟交接',null);
INSERT INTO zhiban_learning.activities VALUES('${tenantId}','${otherTask}','${target}','PUBLISHED',1,'TEXT_RESPONSE');
INSERT INTO zhiban_learning.activity_versions VALUES('${tenantId}','${otherTask}',1,'${target}','新任务',null);
INSERT INTO zhiban_learning.attempts SELECT tenant_id,'${attempt}','${taskId}',offering_id,1,membership_id,id,2 FROM zhiban_academic.enrollments WHERE membership_id='${learner}';
INSERT INTO zhiban_learning.submissions VALUES('${tenantId}','${submission}','${attempt}',1,3,'我的原文');
INSERT INTO zhiban_learning.submissions VALUES('${tenantId}','${revisionId}','${attempt}',2,4,'复核后补充单位');
INSERT INTO zhiban_assessment.publications VALUES('${tenantId}','${submission}',1,'请补充单位');
INSERT INTO zhiban_academic.courses VALUES('${tenantId}','${otherCourse}','${teacher}','PUBLISHED');
UPDATE zhiban_academic.offerings SET course_id='${otherCourse}' WHERE id='${target}';
INSERT INTO zhiban_academic.enrollments VALUES('${tenantId}','${id()}','${target}','${learner}',1,NULL,'ACTIVE');
INSERT INTO zhiban_learning.attempts SELECT tenant_id,'${secondAttempt}','${otherTask}',offering_id,1,membership_id,id,2 FROM zhiban_academic.enrollments WHERE membership_id='${learner}' AND offering_id='${target}';
INSERT INTO zhiban_learning.submissions VALUES('${tenantId}','${secondSubmission}','${secondAttempt}',1,3,'另一份原文');
GRANT USAGE ON SCHEMA zhiban_assessment TO zhiban_academic_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA zhiban_assessment,zhiban_learning TO zhiban_academic_runtime;
SET ROLE zhiban_academic_runtime; BEGIN;""")
s=s.replace('units:[{id:id()', "units:[{id:id(),kind:'ACTIVITY',target:taskId},{id:id()")
s=s.replace("await post('RESTART',null,8);","""
await post('SCHEDULE',120000,8);
await assert.rejects(()=>post('ANSWER',0,9),e=>e.code==='CONFLICT');
student.now=120001;
assert.equal((await read()).question.text,'第1题');
await post('ANSWER',0,9);
assert.equal((await read()).evidence.rounds,2);
await post('RESTART',null,10);
assert.equal((await read()).mistakes.length,2);
assert.equal((await read({...student,membershipId:peer})).mistakes.length,0);
const me={type:'COLLECTION',mode:'STUDENT',action:'LIST'};
const see=(a=student)=>store.collection(a,source,{...me,mode:a===prof?'TEACHER':'STUDENT'},id());
const noteError={...me,action:'ANNOTATE',id:null,revision:0,activity:quiz,anchor:pins[0],link:1,seq:1,cause:'概念理解'};
const withTags=async()=>(await store.practice(student,source,{...list,withTags:true},id())).paths[0].mistakes.find(r=>r.seq===1).recordedCause;
const errorKey=id();
const marked=await store.collection(student,source,noteError,errorKey);
assert.deepEqual(await store.collection(student,source,noteError,errorKey),marked);
for(const arg of [{seq:3},{link:2},{activity:taskId},{}])await assert.rejects(()=>store.collection(student,source,{...noteError,...arg},id()));
await assert.rejects(()=>store.collection({...student,membershipId:peer},source,noteError,id()));
assert(!(await see(prof)).records.length);
const asked=await store.collection(student,source,{...me,...marked,action:'SHARE'},id());
const entry=(await see(prof)).records.find(r=>r.id===asked.id);
assert.equal(entry.data.place,'当时选择 · No change');
assert(!JSON.stringify(entry).includes('It increased'));
const reviewedError=await store.collection(prof,source,{...me,mode:'TEACHER',...asked,action:'REVIEW',comment:'核对方向和语境'},id());
assert.equal((await see()).records.find(r=>r.id===marked.id).data.comment,'核对方向和语境');
const back=await store.collection(student,source,{...me,...reviewedError,action:'WITHDRAW'},id());
const changedError=await store.collection(student,source,{...noteError,...back,cause:'情境应用'},id());
assert.equal(await withTags(),'情境应用');
assert(!(await read()).mistakes.some(m=>'recordedCause' in m));
await assert.rejects(()=>store.practice(prof,source,{...list,mode:'TEACHER',withTags:true},id()));
assert.equal((await see()).records.find(r=>r.id===marked.id).data.tag,'情境应用');
await store.collection(student,source,{...me,...changedError,action:'REMOVE'},id());
assert.equal(await withTags(),null);
console.log('PASS per-attempt wrong choice, opt-in review, peer and correct-answer denial, replay, withdrawal and correction');
const mine={...me,action:'SAVE',id:null,revision:0,kind:'WORK',anchor:pins[0],data:{title:'作品',rank:0,page:1,proof:submission,task:taskId+'@1',place:'我的贡献',text:'模拟记录',tag:'操作'}};
const key=id();
const historyBefore=await store.collection(student,source,{...me,action:'INDEX'},id());
assert.deepEqual(historyBefore.practiceHistory[0].events.map(e=>e.stage),[1,2,3,4,4]);
assert.deepEqual(historyBefore.practiceHistory[0].events.slice(-2).map(e=>e.round),[1,2]);
assert(!/choice|question|support|reflection/i.test(JSON.stringify(historyBefore.practiceHistory)));
console.log('PASS private practice timeline, transfer and two delayed rounds after restart, answers excluded');
const row=historyBefore.activities.find(r=>r.title==='模拟交接');
assert.equal(row.feedback,null);
assert.deepEqual(row.revisions.map(r=>r.feedback),['请补充单位',null]);
assert(!JSON.stringify(historyBefore).includes('我的原文'));
await c.query('BEGIN; RESET ROLE');
for(let j=0;j<101;j++)await c.query("INSERT INTO zhiban_learning.submissions VALUES($1,$2,$3,$4,9,'多次练习')",[tenantId,id(),attempt,3+j]);
await c.query('SET LOCAL ROLE zhiban_academic_runtime');
const firstPage=await see();
const secondPage=await store.collection(student,source,{...me,before:firstPage.nextProof},id());
assert.equal(firstPage.proofs.length,100);
assert.equal(secondPage.nextProof,null);
assert.equal(new Set([...firstPage.proofs,...secondPage.proofs].map(p=>p.id)).size,103);
assert.equal((await store.collection(student,source,{...me,proofId:submission},id())).proofs[0].answer,'我的原文');
await assert.rejects(()=>store.collection(student,source,{...me,proofId:secondSubmission},id()));
await assert.rejects(()=>store.collection(prof,source,{...me,mode:'TEACHER',proofId:submission},id()));
await store.collection(student,source,mine,key);
await c.query('ROLLBACK');
console.log('PASS 103 submissions, tied timestamps, cursor, old proof save, cross-class denial, version-specific feedback, rollback');
const saved=await store.collection(student,source,mine,key);
assert.deepEqual(await store.collection(student,source,mine,key),saved);
await assert.rejects(()=>store.collection({...student,membershipId:peer},source,mine,id()),e=>e.code==='FORBIDDEN');
assert.equal((await see(prof)).records.length,0);
const choose={...me,action:'EXPORT',items:[saved]};
const carry=await store.collection(student,source,choose,id());
assert.equal(carry.works[0].submission,submission);
assert(!JSON.stringify(carry).includes('我的原文'));
await assert.rejects(()=>store.collection({...student,membershipId:peer},source,choose,id()));
await assert.rejects(()=>store.collection(prof,source,{...choose,mode:'TEACHER'},id()));
const share=await store.collection(student,source,{...me,action:'SHARE',...saved},id());
await assert.rejects(()=>store.collection(student,source,choose,id()));
console.log('PASS selected export, foreign owner, staff and stale revision denial');
assert.equal((await see(prof)).records.length,1);
assert(!JSON.stringify(await see(prof)).includes('我的原文'));
assert.equal((await see({...student,membershipId:peer})).records.length,0);
await store.collection(student,source,{...me,action:'WITHDRAW',...share},id());
assert.equal((await see(prof)).records.length,0);
await assert.rejects(()=>store.collection(prof,source,{...me,action:'REVIEW',mode:'TEACHER',...share,comment:'迟到的意见'},id()));
const note={...mine,kind:'NOTE',data:{...mine.data,proof:'',task:''}};
const n=await store.collection(student,source,note,id());
const exportNote={...me,...n,action:'EXPORT_NOTE'};
const selfNote=(await store.collection(student,source,exportNote,id())).note;
assert.equal(selfNote.pin,pins[0]);assert.equal(selfNote.text,note.data.text);
await assert.rejects(()=>store.collection(student,source,{...exportNote,revision:99},id()));
await assert.rejects(()=>store.collection({...student,membershipId:peer},source,exportNote,id()));
await assert.rejects(()=>store.collection(prof,source,{...exportNote,mode:'TEACHER'},id()));
for (const actor of [prof,{...student,membershipId:peer}])assert(!(await see(actor)).records.some(r=>r.id===n.id));
await assert.rejects(()=>store.collection({...student,membershipId:peer},source,{...me,...n,action:'REMOVE'},id()));
console.log('PASS private bookmark denied to teacher and second enrollment, non-owner deletion refused');
await store.collection(student,source,{...me,...n,action:'REMOVE'},id());
await assert.rejects(()=>store.collection(student,source,exportNote,id()));
assert.equal((await see()).records.length,1);
const other=id();
await c.query(`INSERT INTO zhiban_material.resources(tenant_id,id,offering_id,created_by,source_revision) VALUES('${tenantId}','${other}','${target}','${teacher}',1);
INSERT INTO zhiban_material.versions VALUES('${tenantId}','${other}',1,'B','guide.md','text/markdown','abc',repeat('a',64),'abc','fixture','fixture',100);
UPDATE zhiban_material.resources SET published_revision=1,publication_no=1 WHERE id='${other}';
`);
await c.query("INSERT INTO zhiban_curriculum.outlines(tenant_id,offering_id,published,publication_no,updated_at) VALUES($1,$2,$3,1,1)",[tenantId,target,JSON.stringify([{id:id(),title:'B',units:[{id:id(),kind:'ACTIVITY',target:otherTask},{id:id(),target:other,kind:'MATERIAL'}]}])]);
const staff={...me,mode:'TEACHER'};
prof.grants.push({...prof.grants[0],scopeId:otherCourse});
const ref=(await store.catalog(prof,target,'TEACHER')).refs[0].pin;
await assert.rejects(()=>store.collection(student,source,{...mine,data:{...mine.data,clip:'CAPTION_V1'}},id()));
await assert.rejects(()=>store.collection(prof,source,{...mine,mode:'TEACHER',kind:'UNIT',data:{...mine.data,proof:'',text:'字'.repeat(43),clip:'CAPTION_V1'}},id()));
const draft=await store.collection(prof,source,{...mine,mode:'TEACHER',kind:'UNIT',data:{...mine.data,proof:'',clip:'CAPTION_V1'}},id());
const live=await store.collection(prof,source,{...staff,...draft,action:'PUBLISH'},id());
const imp={...staff,...live,from:source,action:'IMPORT',anchor:ref,task:otherTask+'@1'};
await assert.rejects(()=>store.collection(prof,target,{...imp,task:taskId+'@1'},id()));
await assert.rejects(()=>store.collection({...prof,membershipId:tutor},target,imp,id()));
const requestId=id();
const imported=await store.collection(prof,target,imp,requestId);
assert.deepEqual(await store.collection(prof,target,imp,requestId),imported);
assert.equal((await store.collection(prof,target,{...staff,action:'LIST'},id())).records.find(r=>r.id===imported.id).data.clip,undefined);
console.log('PASS caption permission not copied, invalid length and student flag refused');
const copy=(await store.collection(prof,target,staff,id())).records;
assert.equal(copy.length,1);
assert.equal(copy[0].data.origin.id,live.id);
assert.equal(copy[0].state,'DRAFT');
assert.equal(copy[0].data.task,imp.task);
await store.collection(prof,source,{...staff,...live,action:'UNPUBLISH'},id());
await assert.rejects(()=>store.collection(prof,target,imp,id()));
console.log('PASS independent remap, duplicate import, stale and unauthorized import denial');
const model={...mine,kind:'MICRO',mode:'TEACHER',data:{...mine.data,proof:'',title:'合成表格核对',place:'检查贡献',tag:'模拟签发方'}};
const cert=await store.collection(prof,source,model,id());
const template=await store.collection(prof,source,{...staff,action:'PUBLISH',...cert},id());
const opt={...mine,...saved,revision:3,data:{...mine.data,criterion:template.id+'@'+template.revision}};
await assert.rejects(()=>store.collection(student,source,{...opt,data:{...opt.data,criterion:template.id+'@1'}},id()));
const revised=await store.collection(student,source,opt,id());
const consent=await store.collection(student,source,{...me,...revised,action:'SHARE'},id());
const consentCmd={...staff,...consent,action:'ENDORSE',comment:'模拟核对'};
await assert.rejects(()=>store.collection({...prof,membershipId:tutor},source,consentCmd,id()));
const endorsed=await store.collection(prof,source,consentCmd,id());
assert.equal((await see()).records.find(r=>r.id===saved.id).data.endorsement,'TRIAL');
const proofQuery={...me,action:'TRIAL',id:saved.id};
assert.equal((await store.collection(student,source,proofQuery,id())).trial.state,'TRIAL');
await assert.rejects(()=>store.collection({...student,membershipId:peer},source,proofQuery,id()));
const revoked=await store.collection(prof,source,{...staff,...endorsed,action:'RETRACT',comment:'模拟复查'},id());
assert.equal((await see()).records.find(r=>r.id===saved.id).data.endorsement,'REVOKED');
await store.collection(prof,source,{...staff,action:'UNPUBLISH',...template},id());
assert((await see()).records.find(r=>r.id===saved.id).stale);
assert.equal((await store.collection(student,source,proofQuery,id())).trial.state,'REVOKED');
const personal=await store.collection(student,source,{...me,...revoked,action:'WITHDRAW'},id());
await assert.rejects(()=>store.collection(student,source,proofQuery,id()));
await store.collection(student,source,{...mine,...personal},id());
assert(!(await see()).records.find(r=>r.id===saved.id).stale);
console.log('PASS explicit simulated template binding, endorsement, revocation and version recheck');
const manager={...prof,membershipId:peer,grants:[{roleCode:'TENANT_ADMIN',scopeKind:'TENANT',scopeId:null,validFrom:0,validUntil:null}]};
const proposal=await store.collection(student,source,{...note,kind:'PRIOR'},id());
const submitted=await store.collection(student,source,{...me,...proposal,action:'SHARE'},id());
const reviewed=await store.collection(prof,source,{...staff,...submitted,action:'REVIEW',comment:'仅供模拟'},id());
const decision={type:'PRIOR_TRIAL',action:'ACCEPTED',...reviewed,offering:source,reason:'模拟审批'};
for(const actor of [prof,student,{...manager,membershipId:teacher},{...manager,membershipId:learner}])
 await assert.rejects(()=>priorDecision(c,actor,decision,id()));
assert.equal((await priorDecision(c,manager,{type:'PRIOR_TRIAL',action:'LIST'},id())).rows.length,1);
await c.query('BEGIN');
try{
 const returned=await priorDecision(c,manager,{...decision,action:'RETURNED',reason:'补充合成来源'},id());
 assert.equal((await see()).records.find(r=>r.id===returned.id).state,'RETURNED');
 await assert.rejects(()=>priorDecision(c,manager,decision,id()),e=>e.code==='CONFLICT');
 const replacement=await store.collection(student,source,{...note,...returned,kind:'PRIOR',data:{...note.data,text:'更新合成证明'}},id());
 assert.equal((await see()).records.find(r=>r.id===returned.id).state,'PRIVATE');
 const again=await store.collection(student,source,{...me,...replacement,action:'SHARE'},id());
 const newReview=await store.collection(prof,source,{...staff,...again,action:'REVIEW',comment:'补充后复核'},id());
 await priorDecision(c,manager,{...decision,...newReview},id());
 assert.equal((await see()).records.find(r=>r.id===returned.id).state,'ACCEPTED');
 console.log('PASS prior simulation: returned, stale decision refused, private amendment, resubmit, separate approval');
}finally{await c.query('ROLLBACK');}
const decideKey=id();
const decided=await priorDecision(c,manager,decision,decideKey);
assert.deepEqual(await priorDecision(c,manager,decision,decideKey),decided);
assert.equal((await see()).records.find(r=>r.id===decided.id).state,'ACCEPTED');
assert.equal((await priorDecision(c,manager,{type:'PRIOR_TRIAL',action:'LIST'},id())).rows.length,0);
const english={...model,kind:'ENGLISH',data:{...model.data,task:quiz+'@1',title:'合成英语练习',text:'Please check the value and record the difference.'}};
await assert.rejects(()=>store.collection(prof,source,english,id()));
for(const tag of ['基础诊断','词汇','语法','阅读理解','长难句','写作修订','翻译','综合模拟']){
 const plan=await store.collection(prof,source,{...english,data:{...english.data,tag}},id());
 await store.collection(prof,source,{...staff,...plan,action:'PUBLISH'},id());
 assert((await see()).records.some(r=>r.id===plan.id&&r.data.tag===tag));
}
await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN' WHERE membership_id=$1",[learner]);
await assert.rejects(()=>see());
await c.query("UPDATE zhiban_academic.enrollments SET status='ACTIVE' WHERE membership_id=$1",[learner]);
console.log('PASS separate prior reviewer, actor/approver separation, eight general English templates, enrollment loss');
const otherWork={...mine,anchor:ref,data:{...mine.data,title:'表格核对',proof:secondSubmission,task:otherTask+'@1'}};
const mapping=await store.collection(prof,target,{...model,kind:'MAP',anchor:ref,data:{...model.data,tag:'课程实践示例',title:'表格数据复核',task:otherTask+'@1'}},id());
const bound=await store.collection(prof,target,{...staff,...mapping,action:'PUBLISH'},id());
otherWork.data.criterion=bound.id+'@'+bound.revision;
const otherSaved=await store.collection(student,target,otherWork,id());
await assert.rejects(()=>store.collection(student,source,{...choose,items:[otherSaved]},id()));
await c.query('BEGIN');
try{
 await store.collection(student,target,{...otherWork,data:{...otherWork.data,title:'应回滚'}},id());
 await assert.rejects(()=>store.collection(student,target,{...otherWork,data:{...otherWork.data,proof:submission}},id()));
}finally{await c.query('ROLLBACK');}
assert.equal((await store.collection(student,target,{...me,action:'INDEX'},id())).entries.length,1);
console.log('PASS independent practice mapping, second course, foreign submission denial, rollback without orphan');
if(process.env.R6_BROWSER==='1'){
 const {default:verify}=await import(process.cwd()+'/docs/v2/product-replanning/evidence/collection-browser.cjs');
 await verify({tenantId,revisionId,source,target,otherCourse,course,chapter,pin:pins[0],material,store,prof,student});
 await post("RESTART",null,(await read()).revision);
}
await c.query("UPDATE zhiban_academic.offerings SET status='CLOSED' WHERE id=$1",[source]);
const getArchive=async()=>store.collection(student,source,{...me,action:'INDEX'},id());
assert((await getArchive()).closed);
assert((await getArchive()).practice.attempts>=4);
assert((await getArchive()).activities.length);
assert(!JSON.stringify(await getArchive()).includes('我的原文'));
await assert.rejects(()=>see());
await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN' WHERE membership_id=$1",[learner]);
await assert.rejects(()=>getArchive());
await c.query("UPDATE zhiban_academic.enrollments SET status='ACTIVE' WHERE membership_id=$1",[learner]);
await c.query("UPDATE zhiban_academic.offerings SET status='OPEN' WHERE id=$1",[source]);
console.log('PASS closed archive, no original answer, active enrollment recheck and revoked trial lookup');
await c.query("UPDATE zhiban_learning.activities SET status='WITHDRAWN' WHERE activity_type='TEXT_RESPONSE'");
assert((await see()).records.find(r=>r.id===saved.id).stale);
console.log('PASS repeated review, early gate, restart history, proof ownership, sharing, withdrawal, private note removal and version invalidation');
""")
s=s.replace(" await prior.query('ROLLBACK');",'''
 await prior.query(readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0005_study_collection.sql','utf8'));
await prior.query(readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0006_error_review.sql','utf8'));
 await prior.query('ROLLBACK');
 assert.equal((await prior.query("SELECT to_regclass('zhiban_learner.collection') AS old")).rows[0].old,null);
''')
s=s.replace("assert.equal((await c.query('SELECT * FROM zhiban_learner.goal_evidence')).rowCount,0);", "assert.equal((await c.query('SELECT * FROM zhiban_learner.collection')).rowCount,0);assert.equal((await c.query('SELECT * FROM zhiban_learner.collection_events')).rowCount,0);assert.equal((await c.query('SELECT * FROM zhiban_learner.goal_evidence')).rowCount,0);")
# Keep the source fixture intact. Substitute synthetic English prompts before the first publication.
s=s.replace("question:'第'+i+'题'", '''question:['The reading went up. What happened?','What does a rise in temperature mean?','Output rose in June. What changed?','Which word means an increase?'][i-1]''')
s=s.replace("label:'甲'","label:['It increased','It got warmer','Production increased','A rise'][i-1]").replace("label:'乙'","label:'No change'")
s=s.replace("'第4题'","'Which word means an increase?'").replace("'第1题'","'The reading went up. What happened?'")
s=s.replace("const plan=await store.collection(prof,source,{...english,data:{...english.data,tag}}","const plan=await store.collection(prof,source,{...english,data:{...english.data,tag,title:tag+'合成练习'}}")
print(s)
PY
