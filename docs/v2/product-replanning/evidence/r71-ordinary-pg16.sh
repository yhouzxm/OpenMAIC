#!/usr/bin/env bash
# Keep the original support fixture and use its isolated Unix socket only.
set -euo pipefail
cd "$(dirname "$0")/../../.."/..
{
  sed '/WorkspacePgTransaction/d; s@tx.support(who,@require("./lib/zhiban/infrastructure/workspace/postgres/support").activitySupport(c,who,@; /^    const { token } = await apply/,$d' docs/v2/product-replanning/evidence/activity-support-pg16.sh
  cat <<'BODY'
    await c.query('RESET ROLE');
    await c.query(require('fs').readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0009_activity_moments.sql','utf8'));
    await c.query('GRANT USAGE ON SCHEMA zhiban_assessment TO zhiban_academic_runtime; GRANT SELECT ON zhiban_assessment.publications TO zhiban_academic_runtime; SET ROLE zhiban_academic_runtime');
    const read=()=>apply(learner,'MOMENT',{sampling:null});
    const save=(token,decision,ratings=null)=>apply(learner,'MOMENT',{sampling:{decision,ratings,token}});
    assert.equal((await read()).stage,'PRACTICE');
    await assert.rejects(apply(prof,'MOMENT',{sampling:null}));
    await assert.rejects(apply(tutor,'MOMENT',{sampling:null}));
    const active=await save((await read()).token,'BEGIN');
    assert.equal(active.state,'ACTIVE');
    await c.query('UPDATE zhiban_learning.attempts SET revision=revision+1');
    assert.equal((await read()).state,'EXPIRED');
    await assert.rejects(save(active.token,'ANSWER',{confidence:4,difficulty:3,mood:2}));
    await c.query('RESET ROLE');
    await c.query("UPDATE zhiban_learning.attempts SET status='SUBMITTED'");
    await c.query("INSERT INTO zhiban_learning.submissions VALUES ($1,$2,$3,1,'hidden',50)",[tenantId,other,attempt]);
    await c.query("INSERT INTO zhiban_academic.enrollments VALUES ($1,$2,$3,$4,'ACTIVE',1,null)",[tenantId,id(),offering,other]);
    await c.query('SET ROLE zhiban_academic_runtime');
    assert.equal((await read()).stage,'SUBMITTED');
    const started=await save((await read()).token,'BEGIN');
    const result=await save(started.token,'ANSWER',{confidence:2,difficulty:4,mood:3});
    assert.equal(result.state,'DONE');
    assert.equal(result.suggestion,'TUTOR');
    const peer={...learner,membershipId:other};
    const theirs=await apply(peer,'MOMENT',{sampling:null});
    assert.deepEqual(theirs.history,[]);
    await assert.rejects(apply(peer,'MOMENT',{sampling:{decision:'BEGIN',token:started.token,ratings:null}}));
    await assert.rejects(save(started.token,'ANSWER',{confidence:1,difficulty:2,mood:4}));
    assert.equal((await c.query('select count(*) from zhiban_learner.activity_support')).rows[0].count,'0');
    await assert.rejects(c.query('DELETE FROM zhiban_learner.activity_moments'));
    await c.query('RESET ROLE');
    await c.query("INSERT INTO zhiban_assessment.publications VALUES ($1,$2,$3,1,'hidden',5,5)",[tenantId,id(),other]);
    await c.query('SET ROLE zhiban_academic_runtime');
    const feedback=await read();
    assert.equal(feedback.stage,'FEEDBACK');
    assert(!JSON.stringify(feedback).includes('hidden'));
    await c.query('UPDATE zhiban_learning.attempts SET updated_at=51,revision=revision+1');
    assert.equal((await read()).stage,'RETRY');
    await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN'");
    await assert.rejects(read());
    await c.query("UPDATE zhiban_academic.enrollments SET status='ACTIVE',valid_from=45");
    assert.deepEqual((await read()).history,[]);
    await assert.rejects(save(started.token,'ANSWER',{confidence:2,difficulty:4,mood:3}));
    console.log('PG16 PASS ordinary EMA: teacher/tutor denied, stale work, submitted, private answer, no support ticket, peer isolation, immutable, feedback, retry, withdrawal, re-enrollment');
  } finally {await c.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
TS
)"
BODY
} | bash -e
