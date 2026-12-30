#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."/..
sed 's@^cd .*@@; /    await c.query("UPDATE zhiban_academic.enrollments SET status=.WITHDRAWN/i\
    const trend=(who)=>require("./lib/zhiban/infrastructure/workspace/postgres/support").activitySupport(c,{...who,now:Date.now()},{offering,action:"TREND",trend:true});\
    assert.equal((await trend(learner)).days[0].confidence,2);\
    assert.deepEqual((await trend(peer)).days,[]);\
    assert.deepEqual((await trend(prof)).days,[]);\
    const ask=await apply(learner,"CONTEXT");\
    await apply(learner,"SEND",{token:ask.token,difficulty:"TIME",message:"private-body"});\
    const teacherView=await trend(prof);\
    assert.equal(teacherView.queue[0].category,"TIME");\
    assert(!/private-body|mood|confidence|difficulty/.test(JSON.stringify(teacherView)));\
    await c.query("UPDATE zhiban_learning.activities SET published_version=2");\
    assert.deepEqual((await trend(learner)).days,[]);\
    assert.deepEqual((await trend(prof)).queue,[]);\
    await c.query("UPDATE zhiban_learning.activities SET published_version=1");\
    await c.query("UPDATE zhiban_academic.assignments SET status=\\x27REMOVED\\x27");\
    await assert.rejects(trend(tutor));
/    await assert.rejects(read());/a\
    await assert.rejects(trend(learner));\
    assert.deepEqual((await trend(prof)).queue,[]);\
    console.log("PG16 PASS heat privacy, version, queue, tutor revocation and withdrawal");
' docs/v2/product-replanning/evidence/r71-ordinary-pg16.sh | bash -e
