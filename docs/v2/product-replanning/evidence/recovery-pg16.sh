#!/usr/bin/env bash
set -euo pipefail
# Extend the isolated R4 fixture without changing the prior acceptance record.
source_file="$(dirname "$0")/cooperation-pg16.sh"
extra=$(mktemp)
trap 'rm -f "$extra"' EXIT
cat >"$extra" <<'TS'
const trial={type:'CREATE_STUDY',id:g.id,revision:'0',title:'合成研究',purpose:'观察恢复',instrument:'自报',invitation:'自愿参与',items:[{id:'q1',prompt:'下一步',reverse:false}],plan:{version:'v1',dimensions:['GOAL','STRATEGY','HELP'],condition:'PERSONAL',scope:'本组合成成员',retention:'验收结束删除',limits:'不推断因果',approved:true}};
const assistant={...prof,membershipId:tutor};
await assert.rejects(()=>send(assistant,trial),e=>e.code==='FORBIDDEN');
const {study}=await send(prof,trial);
const research=who=>db.read(who,source,{kind:'STUDY',group:g.id,study,after:null});
await assert.rejects(()=>research(assistant),e=>e.code==='FORBIDDEN');
const round={id:g.id,study};
await send(prof,{...round,type:'SET_STUDY_ARM',arm:'SUPPORT',revision:'1'});
await send(a,{...round,type:'STUDY_CONSENT',revision:'1',armRevision:'1'});
await send(b,{...round,type:'STUDY_DECLINE',revision:'1',armRevision:'1'});
await send(prof,{...round,type:'SET_STUDY_PHASE',revision:'4',phase:'ACTIVE'});
const report=await send(a,{type:'REQUEST_SUPPORT',id:g.id,milestone:'investigate',category:null,difficulty:'本人私密信息',moment:'FEEDBACK',confidence:'LOW',preference:'EXAMPLE'});
const current=async()=>(await support(a)).rows.find(x=>x.id===report.id);
assert.equal((await current()).recovery.suggested,null);
const act=async(move,options={})=>({type:'RECOVERY_STEP',id:g.id,request:report.id,revision:(await current()).revision,move,message:'教学私密内容',...options});
const offer=await act('OFFER',{strategy:'PLAN',intensity:'分步指导'});
await assert.rejects(()=>send(a,offer),e=>e.code==='FORBIDDEN');
await send(prof,offer);
const adopt=await act('ADOPT');
await send(a,adopt);
await assert.rejects(()=>send(a,adopt),e=>e.code==='CONFLICT');
await send(prof,await act('STOP'));
assert.equal((await current()).recovery.proposal,null);
await send(prof,await act('OFFER',{strategy:'RESUME',intensity:'轻提示'}));
await send(a,await act('SKIP'));
await send(a,await act('CORRECT',{category:'TIME'}));
assert.equal((await current()).recovery.proposal,null);
await send(a,await act('PLAN'));
assert(!(await support(b)).rows.some(x=>x.id===report.id));
await send(prof,{...round,type:'SET_STUDY_PHASE',revision:'5',phase:'POST'});
await send(prof,{...round,type:'SET_STUDY_PHASE',revision:'6',phase:'CLOSED'});
const data=await research(prof);
assert.equal(data.rows.length,1);
assert.equal(data.rows[0].observations.STRATEGY,'PLAN@r5.1');
assert.equal(data.rows[0].observations.GOAL,1);
assert.equal(data.rows[0].observations.HELP,1);
assert(!JSON.stringify(data).includes('私密'));
assert(!('rows' in await research(b)));
const cmd={...round,datasetDigest:data.datasetDigest};
await send(prof,{...cmd,type:'REVIEW_STUDY',revision:'7',message:'仅供技术验证'});
const exportCmd={...cmd,type:'EXPORT_STUDY',revision:'8'};
const exportKey=id();
const output=await send(prof,exportCmd,source,exportKey);
assert(!output.download.text.includes(learner));
assert(output.download.text.includes('PLAN@r5.1'));
await send(a,{...round,type:'STUDY_WITHDRAW',revision:'1'});
assert.equal((await research(prof)).rows.length,0);
await assert.rejects(()=>send(prof,exportCmd,source,exportKey),e=>e.code==='CONFLICT');
assert.equal((await current()).recovery.suggested,'PLAN');
console.log('PASS PG16 restricted research, unknown evidence, strategy version, stop/restart, correction, refusal, scoped observations, reviewed export and withdrawal');
TS
sed "/^await c.query(\"UPDATE zhiban_academic.enrollments/i PLACEHOLDER" "$source_file" | sed "/^PLACEHOLDER$/ { r $extra
 d
}" | bash -o pipefail
