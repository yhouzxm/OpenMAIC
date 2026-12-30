#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
{
sed '/WorkspacePgTransaction/d; s@tx.support(@require("./lib/zhiban/infrastructure/workspace/postgres/support").activitySupport(c,@; /^    const { token } = await apply/,$d' docs/v2/product-replanning/evidence/activity-support-pg16.sh
cat <<'BODY'
    const now = Date.now(), day=86400000;
    const ask = async (who,fields={})=>require("./lib/zhiban/infrastructure/workspace/postgres/support").activitySupport(c,{...who,now},{action:'DECISIONS',trend:true,offering,...fields});
    const first=async()=> (await ask(prof)).learners[0].cases[0];
    for(const who of [learner,{...prof,grants:[]}]) await assert.rejects(ask(who));
    await assert.rejects(ask(prof,{offering:id()}));
    const start={...learner,now:now-2*day};
    const request=await apply(start,'SEND',{token:(await apply(start,'CONTEXT')).token,difficulty:'TIME',impact:4,message:'private-body'});
    assert.deepEqual((await first()).priority,{row:3,column:0,level:2});
    assert(!/hidden|private-body|mood|difficulty|confidence/.test(JSON.stringify(await ask(tutor))));
    await apply({...prof,now:now-day},'REPLY',{...request,message:'keep',strategy:'PLAN',nextStep:'read'});
    assert.equal((await first()).priority,null);
    await apply({...learner,now:now-1000},'MORE',{id:request.id,revision:2,message:'more',impact:5});
    assert.deepEqual((await first()).priority,{row:4,column:1,level:3});
    await apply({...prof,now:now-500},'REPLY',{id:request.id,revision:3,message:'keep',strategy:'PLAN',nextStep:'read'});
    await apply({...learner,now},'MORE',{id:request.id,revision:4,message:'more'});
    assert.equal((await first()).priority,null);
    assert.equal((await first()).reports,2);
    await c.query("update zhiban_academic.assignments set status='REMOVED'");
    await assert.rejects(ask(tutor));
    await c.query("update zhiban_learning.activities set published_version=2");
    assert.equal(await first(),undefined);
    await c.query("update zhiban_learning.activities set published_version=1");
    await c.query("update zhiban_academic.enrollments set status='WITHDRAWN'");
    assert.deepEqual((await ask(prof)).learners,[]);
    await c.query("update zhiban_academic.enrollments set status='ACTIVE',valid_from=45");
    assert.equal(await first(),undefined);
    console.log('PASS PG16 decisions: days, same-day repeat, missing impact, roles, revocation, withdrawal, rejoin, wrong class, version and privacy');
  } finally {await c.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
TS
)"
BODY
} | bash -e
