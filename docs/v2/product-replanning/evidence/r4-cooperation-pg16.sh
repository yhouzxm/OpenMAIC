#!/usr/bin/env bash
set -euo pipefail
src=$(dirname "$0")/cooperation-pg16.sh
{
sed '/^const support=who/,$d' "$src"
cat <<'TS'
const act=async(who,action,extra={})=>send(who,{...claim,action,revision:(await read(who)).revision,...extra});
const parent=page.rows[0].id;
const active=(await read(prof)).rows[0];
assert.equal(active.contributor,peer);
assert.equal((await read(a)).rows[0].contributor,null);
await assert.rejects(()=>act(a,'RELIEF',{parent:active.id}),e=>e.code==='FORBIDDEN');
await act(prof,'RELIEF',{parent:active.id});
await act(b,'CLAIM');
await assert.rejects(()=>act(prof,'RELIEF',{parent:active.id}),e=>e.code==='CONFLICT');
assert.equal((await c.query('SELECT * FROM zhiban_pbl.confirmations')).rowCount,0);
console.log('PASS PG16 teacher relief limited to active assignment, peer refusal, no identity projection to peers');
await act(a,'WINDOW',{note:'周三晚，缺席请先记录。'});
await assert.rejects(()=>act(b,'AMEND',{parent}),e=>e.code==='FORBIDDEN');
await act(a,'AMEND',{parent,note:'更正为复核两组读数'});
assert.equal((await read(a)).rows[0].facts.referencedWork,page.rows[0].facts.workRevision);
await act(a,'SHARE',{consent:true,conditions:'相同时间',note:'模拟记录甲'});
const share=(await read(a)).rows[0].id;
await assert.rejects(()=>act(a,'COMPARE',{parent:share,conditions:'同一批次'}),e=>e.code==='FORBIDDEN');
await act(b,'COMPARE',{parent:share,conditions:'同一批次',note:'模拟回复乙'});
await act(prof,'FEATURE',{parent:share,note:'模拟精选丙'});
await assert.rejects(()=>act(b,'WITHDRAW',{parent:share}),e=>e.code==='FORBIDDEN');
const closed=await send(prof,{type:'CLOSE_PROJECT',id:project.id,revision:release.revision});
await assert.rejects(()=>act(b,'WINDOW'),e=>e.code==='INVALID_STATE');
await act(a,'WITHDRAW',{parent:share});
await send(prof,{type:'REOPEN_PROJECT',id:project.id,revision:closed.revision});
for(const actor of [prof,a,b])assert(!/模拟记录甲|模拟回复乙|模拟精选丙/.test(JSON.stringify(await read(actor))));
await assert.rejects(()=>act(b,'COMPARE',{parent:share,conditions:'同一批次'}),e=>e.code==='NOT_FOUND');
console.log('PASS PG16 contribution ownership, voluntary share, comparison, curation, withdrawal cascade and stale reply denial');
TS
sed -n '/^const support=who/,/^await send(prof,review);/p' "$src"
cat <<'TS'
await send(prof,{type:'PUBLISH_EVALUATION',id:submitted.id,revision:'0',score:78,feedback:'模拟核对',reason:''});
await act(a,'TRANSFER',{note:'个人温度',basis:'条件不变',level:'独立尝试'});
const previous=(await read(a)).rows[0].id;
const again=()=>act(a,'REVISIT',{parent:previous,note:'个人反思',basis:'交换顺序后对照',level:'轻提示'});
await assert.rejects(again,e=>e.code==='INVALID_STATE');
// Backdate only the synthetic event in this temporary test cluster.
await c.query('RESET ROLE');
await c.query('UPDATE zhiban_pbl.events SET created_at=created_at-86400001 WHERE id=$1',[previous]);
await c.query('SET ROLE zhiban_academic_runtime');
await again();
await assert.rejects(again,e=>e.code==='NOT_FOUND');
assert(!JSON.stringify(await read(b)).includes('个人反思'));
assert(JSON.stringify(await read(prof)).includes('个人反思'));
console.log('PASS PG16 simulated 24h boundary, private revisit, no duplicate');
TS
sed -n '/^const reviewed=/,$p' "$src"
} | bash
