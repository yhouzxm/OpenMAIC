#!/usr/bin/env bash
set -euo pipefail
# Reuse the isolated support schema and scoped actors. No existing database.
python3 - <<'PY' | bash
from pathlib import Path
s=Path('docs/v2/product-replanning/evidence/activity-support-pg16.sh').read_text()
s=s.replace("import { randomUUID as id } from 'crypto';","import {v7 as id} from 'uuid';")
pos=s.index('    const key = { offering, activity')
s=s[:pos]+"""
    await c.query('RESET ROLE');
    await c.query(require('fs').readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0007_study_continuity.sql','utf8'));
    await c.query('SET ROLE zhiban_academic_runtime');
    await c.query("RESET ROLE;GRANT USAGE ON SCHEMA zhiban_assessment,zhiban_curriculum TO zhiban_academic_runtime;GRANT SELECT ON ALL TABLES IN SCHEMA zhiban_assessment,zhiban_curriculum TO zhiban_academic_runtime;SET ROLE zhiban_academic_runtime");
    const day=86400000;
    const afterWeek=async()=> (await tx.read({...learner,now:day*8},{kind:'tasks',state:'OPEN',q:'',limit:10,after:null,offering:null,targets:[activity]})).rows[0];
    await c.query("UPDATE zhiban_learning.activity_versions SET deadline_at=$1",[day*10]);
    const resume=await afterWeek();
    assert(resume.draft && !resume.expired);
    await c.query('UPDATE zhiban_learning.activity_versions SET deadline_at=1000');
    assert((await afterWeek()).expired);
    console.log('PASS week-old draft recoverable before deadline and labeled expired after deadline');
    const action=(a,x)=>tx.study(a,{offering,...x});
    const mark={action:'MARK',kind:'READ',target:activity,revision:null,version:'1',position:2,step:null,startsAt:null,minutes:null};
    const m=await action(learner,mark);
    await assert.rejects(action(learner,mark));
    await assert.rejects(action(prof,{action:'MARKERS'}));
    await assert.rejects(action(learner,{...mark,answer:'x'}));
    await action(learner,{...mark,revision:m.revision,position:3});
    await assert.rejects(action(learner,{...mark,revision:m.revision,position:4}));
    assert.equal((await action(learner,{action:'MARKERS'})).markers[0].position,3);
    const q={action:'REPORT',category:'RETURN',seq:0,event:'REQUEST',id:id()};
    await assert.rejects(action(learner,{...q,body:'x'}));
    await action(learner,q);
    await assert.rejects(action(learner,q));
    await assert.rejects(action(learner,{...q,seq:1,event:'RESUME'}));
    await action(prof,{...q,seq:1,event:'RESUME'});
    await action(learner,{...q,seq:2,event:'REOPEN'});
    await action(prof,{...q,seq:3,event:'CONTACT'});
    await action(learner,{...q,seq:4,event:'CLOSED'});
    await assert.rejects(action(prof,{...q,seq:5,event:'CONTACT'}));
    const r={...q,id:id(),category:'EXTENSION'};
    await action(learner,r);
    await assert.rejects(action(prof,{...r,seq:1,event:'APPROVE'}));
    await action(prof,{...r,seq:1,event:'REFER'});
    await assert.rejects(action({...prof,grants:[]},{action:'REPORTS'}));
    console.log('PASS study marker stale conflict, privacy, feedback re-open and closure, no formal extension');
"""+s[pos:]
s=s.replace("    await assert.rejects(c.query('delete from zhiban_learner.support_steps'));","""
    await assert.rejects(c.query('DELETE FROM zhiban_learner.entry_feedback'));
    await c.query('RESET ROLE');
    await c.query("update zhiban_academic.enrollments set status='WITHDRAWN' where id=$1",[enroll]);
    await c.query('SET ROLE zhiban_academic_runtime');
    await assert.rejects(action(learner,{action:'MARKERS'}));
    assert.equal((await action(prof,{action:'REPORTS'})).events.length,0);
    await c.query('RESET ROLE');
    await c.query("update zhiban_academic.enrollments set status='ACTIVE',valid_from=45 where id=$1",[enroll]);
    await c.query('SET ROLE zhiban_academic_runtime');
    assert.equal((await action(learner,{action:'MARKERS'})).markers.length,0);
    assert.equal((await action(learner,{action:'REPORTS'})).events.length,0);
    console.log('PASS withdrawal, new enrollment period, teacher queue and event immutability');
    await assert.rejects(c.query('delete from zhiban_learner.support_steps'));
    """)
s=s.replace("    console.log(\n      'PG16 PASS learner","    for (const table of ['entry_feedback','study_marker']) assert.equal((await c.query('select * from zhiban_learner.'+table)).rowCount,0);\n    console.log(\n      'PG16 PASS learner")
s=s[:s.index('node_modules/.bin/tsx')]+'''node_modules/.bin/esbuild --bundle --platform=node --packages=external --format=esm --loader=ts <<'TS' | node --input-type=module
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
'''+s[s.index("import { Client }"):s.rindex("TS\n)")]
print(s+'TS')
PY
