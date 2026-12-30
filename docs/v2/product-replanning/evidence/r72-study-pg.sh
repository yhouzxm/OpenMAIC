#!/usr/bin/env bash
# Run the existing isolated R7.1 journey, adding a two-item synthetic study round.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
dir=docs/v2/product-replanning/evidence
tmp=$(mktemp -d /tmp/r72-study.XXXXXXXX)
trap 'rm -f "$tmp/cohort.js"; rmdir "$tmp"' EXIT
sed -e 's/{ ...create, id: team.id,/{ ...create, items:[...create.items,{id:"q2",prompt:"反向示例",reverse:true}], id: team.id,/' \
    -e '/^await asTeacher({ type: .SET_STUDY_PHASE., phase: .ACTIVE/i\
const survey = async (stage,revision)=>{for(const [i,who] of volunteers.entries())await actAs(who,{...ref,type:"STUDY_SURVEY",stage,revision,answers:{q1:i+1,q2:5-i}});};\
await survey("PRE","1");' \
    -e 's/{ ...share, ...ref, sample: received.id }/{ ...share, ...ref, sample: received.id,revision:"2" }/' \
    -e '/^await asTeacher({ type: .SET_STUDY_PHASE., phase: .CLOSED/i\
await survey("POST","3");\
assert.equal((await cohortRead(prof)).scaleCheck,undefined);' \
    -e '/^assert.equal(aggregate.participants/a\
assert.equal((await cohortRead(volunteers[0])).scaleCheck,undefined);\
for (const phase of ["pre","post"])assert.deepEqual(aggregate.scaleCheck[phase],{n:5,constant:0,alpha:1});' \
    -e 's/type: .STUDY_WITHDRAW., revision: .2./type:"STUDY_WITHDRAW",revision:"4"/' \
    -e '/^assert.equal(suppressed.participants/a\
assert.deepEqual(suppressed.scaleCheck,{pre:null,post:null});\
console.log("PASS study-only consent and reverse scoring, pre/post, closed teacher only, withdrawal suppression");' \
    "$dir/r71-cohort.inc.js" >"$tmp/cohort.js"
sed "s|$dir/r71-cohort.inc.js|$tmp/cohort.js|" "$dir/r71-browser-pg.sh" | bash -e
