#!/usr/bin/env bash
# Extend the single-use PG16 fixture. The extra offerings have no course tasks.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
{
cat <<'RUNNER'
# The native course DSL is ESM-only. Use the same Node aliases as the isolated host.
run_fixture() {
  printf '%s' "$1" | node_modules/.bin/esbuild --bundle --loader=ts --format=esm --platform=node --packages=external \
    --alias:@="$PWD" --alias:server-only="$PWD/node_modules/server-only/empty.js" \
    --alias:next/server=next/server.js --alias:next/headers=next/headers.js \
    --banner:js='import {createRequire} from "node:module"; const require=createRequire(import.meta.url);' | node --input-type=module
}
RUNNER
sed 's@node_modules/.bin/tsx -e@run_fixture@; /^    const { token } = await apply/,$d' docs/v2/product-replanning/evidence/activity-support-pg16.sh
cat <<'BODY'
    const catalog=async actor=>{
      let after=null;
      const rows=[];
      do {
        const page=await tx.read(actor,{kind:'courses',q:'',offering:null,after,state:'OPEN',limit:50});
        rows.push(...page.rows);
        after=page.next;
      } while(after);
      return rows;
    };
    const ids=Array.from({length:53},()=>id());
    await c.query('RESET ROLE');
    await c.query(require('fs').readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0009_activity_moments.sql','utf8'));
    await c.query("INSERT INTO zhiban_academic.offerings SELECT $1,x,$2,1,$3,'C','empty',CASE WHEN x=$5 THEN 'CLOSED' ELSE 'OPEN' END,8,1 FROM unnest($4::uuid[]) x",[tenantId,course,term,ids,ids[52]]);
    await c.query("INSERT INTO zhiban_academic.enrollments SELECT $1,gen_random_uuid(),x,$2,'ACTIVE',1,null FROM unnest($3::uuid[]) x",[tenantId,membershipId,ids.slice(1)]);
    await c.query('SET ROLE zhiban_academic_runtime');
    const list=await catalog(learner);
    assert.equal(list.length,52);
    assert.deepEqual(new Set(list.map(x=>x.id)),new Set([offering,...ids.slice(1,52)]));
    assert(list.every(x=>x.mode==='STUDENT'));
    assert.equal((await catalog(prof)).length,53);
    assert.equal((await catalog(tutor)).length,1);
    assert.equal((await catalog({...learner,membershipId:other})).length,0);
    assert.deepEqual((await tx.support(learner,{action:'TREND',trend:true,offering:ids[51]})).days,[]);
    await assert.rejects(tx.support(learner,{action:'TREND',trend:true,offering:ids[0]}));
    await assert.rejects(tx.support(learner,{action:'TREND',trend:true,offering:ids[52]}));
    await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN' WHERE offering_id=$1",[ids[51]]);
    assert(!(await catalog(learner)).some(x=>x.id===ids[51]));
    await assert.rejects(tx.support(learner,{action:'TREND',trend:true,offering:ids[51]}));
    console.log('PASS PG16 heat catalog: 52 active enrollments across pages, 53 owner offerings, 1 assigned, empty class, closed, nonmember and withdrawn denied');
  } finally {await c.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
TS
)"
BODY
} | bash -e
