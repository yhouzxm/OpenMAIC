#!/usr/bin/env bash
# Extend the original disposable PG16 fixture, including its migration 0009 and two learners.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
original=docs/v2/product-replanning/evidence/r71-ordinary-pg16.sh
grep -q 'const peer=' "$original"
{
  sed '/^cd /d; /const peer=/q' "$original"
  cat <<'BODY2'
    const {activitySupport}=require('./lib/zhiban/infrastructure/workspace/postgres/support');
    const moment=(who=learner,patch={})=>activitySupport(c,{...who,now:Date.now()},{offering,action:'MOMENT',source:'LECTURE',activity:resource,version:1,sampling:null,...patch},c);
    const trend=(who)=>activitySupport(c,{...who,now:Date.now()},{offering,action:'TREND',trend:true},c);
    const [resource,pin,slot,generation,session,dispatch]=Array.from({length:6},()=>id());
    await c.query('RESET ROLE');
    await c.query(require('fs').readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0010_context_moments.sql','utf8'));
    await c.query(`CREATE SCHEMA zhiban_content; CREATE SCHEMA zhiban_bridge; CREATE SCHEMA zhiban_classroom;
      CREATE TABLE zhiban_content.resources(tenant_id uuid,offering_id uuid,id uuid,active_publication_id uuid,policy_version text,state text);
      CREATE TABLE zhiban_content.operations(tenant_id uuid,resource_id uuid,state text);
      CREATE TABLE zhiban_content.publications(tenant_id uuid,offering_id uuid,resource_id uuid,id uuid,publication_no int,bridge_slot_id uuid,bridge_generation_id uuid);
      CREATE TABLE zhiban_bridge.resource_slots(tenant_id uuid,slot_id uuid,active_generation_id uuid,state text);
      CREATE TABLE zhiban_bridge.resource_generations(tenant_id uuid,slot_id uuid,generation_id uuid,state text);
      CREATE TABLE zhiban_classroom.sessions(tenant_id uuid,id uuid,offering_id uuid,state text,opens_at bigint,closes_at bigint);
      CREATE TABLE zhiban_classroom.dispatches(tenant_id uuid,id uuid,offering_id uuid,session_id uuid,kind text,target_id uuid,target_version text,state text);
      CREATE TABLE zhiban_classroom.entries(tenant_id uuid,dispatch_id uuid,membership_id uuid,entered_at bigint);
      GRANT USAGE ON SCHEMA zhiban_content,zhiban_bridge,zhiban_curriculum,zhiban_classroom TO zhiban_academic_runtime;
      GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA zhiban_content,zhiban_bridge,zhiban_curriculum,zhiban_classroom TO zhiban_academic_runtime`);
    await c.query("INSERT INTO zhiban_content.resources VALUES($1,$2,$3,$4,'content-text-v1','PUBLISHED')",[tenantId,offering,resource,pin]);
    await c.query('INSERT INTO zhiban_content.publications VALUES($1,$2,$3,$4,1,$5,$6)',[tenantId,offering,resource,pin,slot,generation]);
    await c.query("INSERT INTO zhiban_bridge.resource_slots VALUES($1,$2,$3,'ENABLED')",[tenantId,slot,generation]);
    await c.query("INSERT INTO zhiban_bridge.resource_generations VALUES($1,$2,$3,'ACTIVE')",[tenantId,slot,generation]);
    await c.query("INSERT INTO zhiban_classroom.sessions VALUES($1,$2,$3,'PUBLISHED',null,null)",[tenantId,session,offering]);
    await c.query("INSERT INTO zhiban_classroom.dispatches VALUES($1,$2,$3,$4,'LECTURE',$5,'1','ACTIVE')",[tenantId,dispatch,offering,session,resource]);
    await c.query('SET ROLE zhiban_academic_runtime');
    await assert.rejects(moment());
    await c.query('RESET ROLE');
    await c.query('INSERT INTO zhiban_curriculum.outlines VALUES($1,$2,$3,1)',[tenantId,offering,JSON.stringify([{units:[{kind:'LECTURE',target:resource}]}])]);
    await c.query('SET ROLE zhiban_academic_runtime');
    const r=await moment();
    assert.equal(r.state,'OPEN');
    const classroom={source:'CLASSROOM',activity:dispatch};
    assert.equal((await moment(learner,classroom)).stage,'START');
    for(const who of [prof,tutor]) await assert.rejects(moment(who));
    const start={sampling:{decision:'BEGIN',token:r.token,ratings:null}};
    await assert.rejects(moment(peer,start));
    await assert.rejects(moment(learner,{...classroom,...start}));
    const b=await moment(learner,start);
    assert.equal((await moment(learner,start)).token,b.token);
    const answer={sampling:{decision:'ANSWER',token:b.token,ratings:{confidence:3,difficulty:2,mood:5}}};
    assert.equal((await moment(learner,answer)).state,'DONE');
    assert.equal((await moment(learner,answer)).history.length,1);
    await assert.rejects(moment(learner,{sampling:{...answer.sampling,decision:'SKIP',ratings:null}}));
    assert.equal((await trend(learner)).days[0].contexts.LECTURE.confidence,3);
    assert.deepEqual((await trend(peer)).days,[]);
    assert.deepEqual((await trend(prof)).days,[]);
    const help=(actor,action,fields={})=>activitySupport(c,{...actor,now:Date.now()},{action,offering,activity:resource,version:1,source:'LECTURE',...fields},c);
    const ctx=await help(learner,'CONTEXT');
    assert.equal(ctx.request,null);
    const send={token:ctx.token,message:'help only',difficulty:null,impact:5};
    await assert.rejects(help(learner,'SEND',{...send,source:'INTERACTIVE'}));
    await assert.rejects(help(learner,'SEND',{...send,token:b.token}));
    const req=await help(learner,'SEND',send);
    await assert.rejects(help(learner,'SEND',send));
    await assert.rejects(help(peer,'DETAIL',{id:req.id}));
    await assert.rejects(help({...prof,grants:[]},'DETAIL',{id:req.id}));
    const item=await help(prof,'DETAIL',{id:req.id});
    assert(!/mood|confidence|ratings|context_moments/.test(JSON.stringify(item)));
    assert.equal(item.request.steps[0].impact,5);
    const rep=await help(prof,'REPLY',{...req,message:'example',strategy:'EXAMPLE',nextStep:'try'});
    await assert.rejects(help(prof,'REPLY',{...req,message:'again',strategy:'EXAMPLE',nextStep:'try'}));
    assert.equal((await help(learner,'DETAIL',{id:req.id})).request.state,'WAITING');
    assert.equal((await moment()).history.length,1);
    await c.query("UPDATE zhiban_bridge.resource_slots SET state='SUSPENDED'");
    await assert.rejects(help(learner,'CONTEXT'));
    assert.equal((await help(learner,'DETAIL',{id:req.id})).returnUnit,undefined);
    await assert.rejects(moment());
    assert(!(await trend(learner)).days[0].contexts.LECTURE);
    await c.query("UPDATE zhiban_bridge.resource_slots SET state='ENABLED'");
    await c.query('UPDATE zhiban_content.publications SET publication_no=2');
    await assert.rejects(moment());
    assert.deepEqual((await moment(learner,{version:2})).history,[]);
    await assert.rejects(help(learner,'CONTEXT'));
    assert.equal((await help(learner,'CONTEXT',{version:2})).request,null);
    assert.equal((await help(learner,'DETAIL',{id:req.id})).returnUnit,undefined);
    await assert.rejects(moment(learner,classroom));
    await c.query('UPDATE zhiban_content.publications SET publication_no=1');
    await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN'");
    await assert.rejects(moment());
    await assert.rejects(help(prof,'DETAIL',{id:req.id}));
    await assert.rejects(help(learner,'RECEIVED',rep));
    await c.query("UPDATE zhiban_academic.enrollments SET status='ACTIVE',valid_from=45");
    await assert.rejects(help(learner,'DETAIL',{id:req.id}));
    await assert.rejects(help(prof,'DETAIL',{id:req.id}));
    assert.equal((await help(learner,'CONTEXT')).request,null);
    console.log('PASS PG16 context support: no automatic request, separate tokens, explicit impact, duplicate rejection, peer/role denial, suspension, version isolation, withdrawal and rejoin');
    assert.deepEqual((await moment()).history,[]);
    await assert.rejects(c.query('DELETE FROM zhiban_learner.context_moments'));
    await c.query('RESET ROLE; CREATE OR REPLACE FUNCTION zhiban_identity.current_tenant_id() RETURNS uuid LANGUAGE SQL AS $$SELECT null::uuid$$; SET ROLE zhiban_academic_runtime');
    assert.equal((await c.query('SELECT * FROM zhiban_learner.context_moments')).rowCount,0);
    console.log('PG16 PASS context moments: authorization, unlisted, token separation, replay, privacy, class stage, suspended bridge, replacement, withdrawal, re-enrollment, RLS');
  } finally {await c.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
TS
)"
BODY
} | bash -e
BODY2
} | bash -e
