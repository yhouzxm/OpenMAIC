#!/usr/bin/env bash
# Local disposable PG16. Reuse the same scoped course fixtures; real reminder schema.
set -euo pipefail
base=docs/v2/product-replanning/evidence/activity-support-pg16.sh
{
  sed '/WorkspacePgTransaction/d; /    const key = { offering, activity/,$d' "$base"
  cat <<'REST'
    const {ReminderPgTransaction}=require('./lib/zhiban/infrastructure/reminder/postgres/transaction');
    const {RegistrationPgTransaction}=require('./lib/zhiban/infrastructure/imports/postgres/registrations');
    const registry=new RegistrationPgTransaction(c,async()=>{},async()=>{});
    await c.query(`RESET ROLE;CREATE SCHEMA zhiban_profile;
      CREATE TABLE zhiban_profile.directory_records(tenant_id uuid,membership_id uuid,employee_no text,formal_name text);
      INSERT INTO zhiban_profile.directory_records VALUES
        ('${tenantId}','${teacher}','001','同名教师'),('${tenantId}','${other}','002','同名教师'),
        ('${id()}','${id()}','002','同名教师');
      GRANT USAGE ON SCHEMA zhiban_profile TO zhiban_academic_runtime;
      GRANT SELECT,UPDATE ON zhiban_profile.directory_records TO zhiban_academic_runtime;
      SET ROLE zhiban_academic_runtime`);
    const resolveTeacher=(no,name='同名教师')=>registry.teacherMember(prof,{headTeacherNo:no,headTeacherName:name},true);
    assert.equal(await resolveTeacher('001'),teacher);
    assert.equal(await resolveTeacher('002'),other);
    assert.equal(await resolveTeacher('003'),null);
    await assert.rejects(resolveTeacher('001','不同教师'),/CONFLICT/);
    await assert.rejects(resolveTeacher(''),/INVALID_INPUT/);
    console.log('PASS PG16 same-name teacher number, wrong name, missing number, tenant isolation');
    const rid=id(), sender={...prof,now:2000};
    await c.query(`RESET ROLE;
      CREATE ROLE zhiban_identity_owner;
      CREATE TABLE zhiban_identity.memberships(tenant_id uuid,membership_id uuid,primary key(tenant_id,membership_id));
      INSERT INTO zhiban_identity.memberships values ('${tenantId}','${teacher}');
      CREATE SCHEMA zhiban_followup;
      CREATE TABLE zhiban_followup.cases(tenant_id uuid,offering_id uuid,id uuid,membership_id uuid,enrollment_id uuid,activity_id uuid,activity_version int,activity_title text,state text,revision bigint,primary key(tenant_id,offering_id,id));
      INSERT INTO zhiban_followup.cases values ('${tenantId}','${offering}','${rid}','${membershipId}','${enroll}','${activity}',1,'A','OPEN',1);
      GRANT USAGE ON SCHEMA zhiban_followup TO zhiban_academic_runtime;
      GRANT SELECT,UPDATE ON zhiban_followup.cases TO zhiban_academic_runtime;`);
    await c.query(require('fs').readFileSync('lib/zhiban/infrastructure/reminder/postgres/migrations/0001_reminder.sql','utf8'));
    await c.query('SET ROLE zhiban_academic_runtime');
    const r=new ReminderPgTransaction(c), command={type:'SEND_REMINDER',caseId:rid,revision:'1',title:'核对',body:'请核对',onlyIfOverdue:true};
    const preview=async()=> (await r.read(sender,offering,rid,null)).preview.status;
    const send=async(conn,k)=>{
      await conn.query('BEGIN');
      try{
        const result=await new ReminderPgTransaction(conn).execute(sender,offering,command,k);
        await conn.query('COMMIT');return result;
      }catch(e){await conn.query('ROLLBACK');throw e;}
    };
    assert.equal(await preview(),'READY');
    await assert.rejects(r.read(learner,offering,rid,null),/FORBIDDEN/);
    await assert.rejects(r.read({...sender,tenantId:id()},offering,rid,null),/FORBIDDEN/);
    await c.query("UPDATE zhiban_academic.enrollments SET status='WITHDRAWN'");
    assert.equal(await preview(),'WITHDRAWN');
    await assert.rejects(send(c,id()),/FORBIDDEN/);
    await c.query("UPDATE zhiban_academic.enrollments SET status='ACTIVE';UPDATE zhiban_learning.activities SET published_version=2");
    assert.equal(await preview(),'NOT_DUE');
    await assert.rejects(send(c,id()),/INVALID_STATE/);
    await c.query('UPDATE zhiban_learning.activities SET published_version=1');
    const otherClient=new Client({host:process.env.PGHOST});await otherClient.connect();
    try {
      await otherClient.query('BEGIN');
      await otherClient.query('SELECT id FROM zhiban_learning.attempts FOR UPDATE');
      const waiting=assert.rejects(send(c,id()),/INVALID_STATE/);
      for(let i=0;i<100;i++){
        const lock=await otherClient.query('SELECT pg_blocking_pids($1) AS blockers',[c.processID]);
        if(lock.rows[0].blockers.length)break;
        if(i===99)throw Error('Expected blocked transaction');
        await new Promise(res=>setTimeout(res,10));
      }
      await otherClient.query(`insert into zhiban_learning.submissions values('${tenantId}','${id()}','${attempt}',1,'test',900);COMMIT`);
      await waiting;
      assert.equal(await preview(),'SUBMITTED');
      await otherClient.query('DELETE FROM zhiban_learning.submissions;SET ROLE zhiban_academic_runtime');
      const key=id()+'_'+rid;
      const [first,replay]=await Promise.all([send(c,key),send(otherClient,key)]);
      assert.deepEqual(first,replay);
      assert.equal(await preview(),'PENDING');
      await assert.rejects(send(c,id()),/CONFLICT/);
      assert.equal((await r.read(learner,offering,null,null)).rows.length,1);
      assert.equal((await r.read(learner,offering,null,null)).preview,undefined);
      await c.query('UPDATE zhiban_academic.courses SET owner_membership_id=NULL');
      await assert.rejects(send(c,key),/FORBIDDEN/);
      console.log('PASS PG16 preview, role, tenant, withdrawal, version, concurrent submission, concurrent replay, single delivery, revoked replay');
    } finally {await otherClient.end();}
  } finally {await c.end();}
})().catch(e=>{console.error(e);process.exitCode=1});
TS
)"
REST
} | bash
