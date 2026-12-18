#!/usr/bin/env bash
set -euo pipefail
# Reuse the original disposable cluster and real goal evidence transaction.
{
sed "/^await post('RESTART',null,8)/,\$d" docs/v2/product-replanning/evidence/practice-pg16.sh
cat <<'REST'
await post('STRATEGY','仅本人策略',8);
await post('REFLECT','仅本人复盘',9);
assert.equal((await read()).evidence.reflection,'仅本人复盘');
assert(!JSON.stringify((await read()).summary).includes('仅本人'));
assert(!JSON.stringify(await read({...student,membershipId:peer})).includes('仅本人'));
assert(!JSON.stringify(await store.practice(prof,source,{...list,mode:'TEACHER'},'')).includes('仅本人'));
await assert.rejects(()=>post('REFLECT','旧修订',9),e=>e.code==='CONFLICT');
await post('RESTART',null,10);
assert.equal((await read()).evidence.strategy,undefined);
console.log('PASS voluntary personal strategy, reflection, teacher/peer/summary exclusion, stale update and restart');
REST
sed -n '/^assert.equal((await read()).summary.stage,0)/,$p' docs/v2/product-replanning/evidence/practice-pg16.sh
} | bash
