#!/usr/bin/env bash
set -euo pipefail
{
sed '/WorkspacePgTransaction/d; /    const tutor =/,$d' docs/v2/product-replanning/evidence/activity-support-pg16.sh
cat <<'REST'
    const {AdvisingPg}=require('./lib/zhiban/infrastructure/workspace/postgres/advising');
    const cl=id(),cm=id(),g=id(),scope=id();
    await c.query(`RESET ROLE;
    CREATE TABLE zhiban_academic.classes(tenant_id uuid,id uuid,active boolean,revision bigint,head_teacher_id uuid,name text,primary key(tenant_id,id));
    CREATE TABLE zhiban_academic.class_members(tenant_id uuid,id uuid,active boolean,revision bigint,class_id uuid,membership_id uuid,primary key(tenant_id,id));
    ALTER TABLE zhiban_academic.enrollments ADD COLUMN revision bigint DEFAULT 1, ADD PRIMARY KEY(tenant_id,id);
    ALTER TABLE zhiban_academic.offerings ADD COLUMN class_id uuid;
    ALTER TABLE zhiban_learning.activity_versions ADD COLUMN published_at bigint;
    ALTER TABLE zhiban_assessment.grades ADD COLUMN id uuid;
    ALTER TABLE zhiban_assessment.publications ADD COLUMN grade_id uuid;
    CREATE SCHEMA zhiban_finalgrade;
    CREATE TABLE zhiban_finalgrade.publications(tenant_id uuid,offering_id uuid,membership_id uuid,enrollment_id uuid,enrollment_from bigint,version int,score_points int);
    INSERT INTO zhiban_finalgrade.publications VALUES
      ('${tenantId}','${offering}','${membershipId}','${enroll}',1,1,7500),
      ('${tenantId}','${offering}','${membershipId}','${enroll}',1,2,7800),
      ('${tenantId}','${offering}','${membershipId}','${enroll}',0,3,8300);
    GRANT USAGE ON SCHEMA zhiban_finalgrade TO zhiban_academic_runtime;
    GRANT SELECT ON zhiban_finalgrade.publications TO zhiban_academic_runtime;
    CREATE TABLE zhiban_identity.role_grants(tenant_id uuid,membership_id uuid,grant_id uuid,role_code text,scope_kind text,scope_id uuid,revoked_at bigint,valid_from bigint,valid_until bigint);
    INSERT INTO zhiban_identity.role_grants VALUES('${tenantId}','${teacher}','${g}','TEACHER','COURSE','${course}',null,1,null);
    INSERT INTO zhiban_academic.classes VALUES('${tenantId}','${cl}',true,1,'${teacher}','班');
    INSERT INTO zhiban_academic.class_members VALUES('${tenantId}','${cm}',true,1,'${cl}','${membershipId}');
    GRANT SELECT ON zhiban_curriculum.outlines TO zhiban_academic_runtime; GRANT USAGE ON SCHEMA zhiban_curriculum,zhiban_assessment TO zhiban_academic_runtime;
    GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA zhiban_academic,zhiban_identity,zhiban_assessment TO zhiban_academic_runtime`);
    await c.query(require('fs').readFileSync('lib/zhiban/infrastructure/learner/postgres/migrations/0008_class_support.sql','utf8'));
    const api=new AdvisingPg(c,c,async()=>{},()=>{},async()=>{});
    assert.deepEqual(await api.find(prof,null,null),[]);
    await c.query(`INSERT INTO zhiban_learner.advisor_scope(tenant_id,id,actor,role_grant,job,approval,class_id,class_revision,member_row,member_revision,enrollment_id,enrollment_revision,starts,expires,outreach)
    VALUES('${tenantId}','${scope}','${teacher}','${g}','HEAD','synthetic','${cl}',1,'${cm}',1,'${enroll}',1,1,100,true); SET ROLE zhiban_academic_runtime`);
    const [target]=await api.find(prof,null,null);
    assert(target);
    await assert.rejects(c.query('UPDATE zhiban_learner.advisor_scope SET scores=true'),/permission denied/);
    assert.deepEqual(await api.find({...prof,tenantId:other},null,null),[]);
    assert.deepEqual(await api.find({...prof,now:100},null,null),[]);
    const read=()=>api.access(prof,target,'READ');
    assert(!(JSON.stringify(await read()).includes('private')));
    assert.equal((await read()).finalPoints,undefined);
    await c.query('RESET ROLE;UPDATE zhiban_learner.advisor_scope SET scores=true; SET ROLE zhiban_academic_runtime');
    assert.equal((await read()).finalPoints,7800);
    const otherDb=new Client({host:process.env.PGHOST});
    await otherDb.connect();
    try{
      await otherDb.query('BEGIN;UPDATE zhiban_learner.advisor_scope SET revoked_at=44');
      const wait=assert.rejects(read(),/FORBIDDEN/);
      for(let i=0;i<50;i++){
        const check=await otherDb.query("SELECT count(*)::int n FROM pg_locks WHERE NOT granted AND locktype='transactionid'");
        if(check.rows[0].n>0)break;
        assert(i<49);
        await new Promise(resolve=>setTimeout(resolve,10))
      }
      await otherDb.query('COMMIT');
      await wait;
      await otherDb.query('UPDATE zhiban_learner.advisor_scope SET revoked_at=null');
    }finally{await otherDb.end()}
    for(const statement of [
       'UPDATE zhiban_academic.classes SET head_teacher_id=null',
       'UPDATE zhiban_academic.class_members SET revision=revision+1',
       'UPDATE zhiban_academic.class_members SET active=false',
       "UPDATE zhiban_academic.enrollments SET status='WITHDRAWN'",
       "UPDATE zhiban_academic.enrollments SET revision=2",
       'UPDATE zhiban_identity.role_grants SET revoked_at=45',
       'RESET ROLE; UPDATE zhiban_learner.advisor_scope SET revoked_at=45; SET ROLE zhiban_academic_runtime'
    ]){
       await c.query('BEGIN;'+statement);
       await assert.rejects(read(),/FORBIDDEN/);
       await c.query('ROLLBACK');
    }
    console.log('PASS PG16 current published total, concurrent revocation, scoped grant, no runtime grant write, tenant, expiry, head, transfer, withdrawal, re-enrollment, role and scope revocation');
  } finally {await c.end();}
})().catch(e=>{console.error(e);process.exitCode=1});
TS
)"
REST
} | bash
