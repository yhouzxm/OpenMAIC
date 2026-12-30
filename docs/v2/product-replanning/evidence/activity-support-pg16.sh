#!/usr/bin/env bash
# Run from the checkout root. No TCP listener or reused database.
set -euo pipefail
umask 077
bin="${ZHIBAN_PG16_BIN:-/usr/lib/postgresql/16/bin}"
"$bin/postgres" --version | grep -q ' 16\.'
x="$(mktemp -d /tmp/zb-support16-XXXXXXXX)"
trap '"$bin/pg_ctl" -D "$x/data" stop -m fast >/dev/null 2>&1 || true; rm -rf -- "$x"' EXIT
export PGHOST="$x" PGPORT=56570 PGDATABASE=postgres PGUSER="$(id -un)" PGSSLMODE=disable
"$bin/initdb" --no-locale -E UTF8 -D "$x/data" -A trust >/dev/null
"$bin/pg_ctl" -D "$x/data" -o "-h '' -k $x -p $PGPORT" -l "$x/log" start >/dev/null
node_modules/.bin/tsx -e "$(cat <<'TS'
import { Client } from 'pg';
import { WorkspacePgTransaction } from './lib/zhiban/infrastructure/workspace/postgres/transaction';
import { randomUUID as id } from 'crypto';
import assert from 'node:assert/strict';
(async () => {
  const c = new Client({ host: process.env.PGHOST });
  await c.connect();
  assert.equal(
    (await c.query('SHOW data_directory')).rows[0].data_directory,
    process.env.PGHOST + '/data',
  );
  try {
    const [
      tenantId,
      membershipId,
      other,
      course,
      term,
      offering,
      enroll,
      activity,
      attempt,
      teacher,
    ] = Array.from({ length: 10 }, () => id());
    await c.query(`create schema zhiban_academic;create schema zhiban_curriculum;create schema zhiban_learning;create schema zhiban_assessment;
create table zhiban_academic.people(tenant_id uuid,membership_id uuid,display_name text);
create table zhiban_academic.courses(tenant_id uuid,id uuid,owner_membership_id uuid,status text,code text);
create table zhiban_academic.terms(tenant_id uuid,id uuid,name text);
create table zhiban_academic.course_versions(tenant_id uuid,id uuid,version int,name text,description text);
create table zhiban_academic.offerings(tenant_id uuid,id uuid,course_id uuid,course_version int,term_id uuid,code text,name text,status text,capacity int,revision bigint);
create table zhiban_academic.assignments(tenant_id uuid,offering_id uuid,membership_id uuid,status text,valid_from bigint,valid_until bigint);
create table zhiban_academic.enrollments(tenant_id uuid,id uuid,offering_id uuid,membership_id uuid,status text,valid_from bigint,valid_until bigint);
create table zhiban_learning.activities(tenant_id uuid,id uuid,offering_id uuid,status text,activity_type text,published_version int);
create table zhiban_learning.activity_versions(tenant_id uuid,activity_id uuid,version int,title text,deadline_at bigint,allow_resubmit boolean);
create table zhiban_learning.attempts(tenant_id uuid,id uuid,offering_id uuid,activity_id uuid,membership_id uuid,activity_version int,enrollment_id uuid,attempt_no int,started_at bigint,updated_at bigint,revision bigint,draft text,status text);
create table zhiban_learning.submissions(tenant_id uuid,id uuid,attempt_id uuid,version int,answer text,submitted_at bigint);
create table zhiban_learning.quiz_definitions(tenant_id uuid,activity_id uuid,mode text);
create table zhiban_assessment.grades(tenant_id uuid,submission_id uuid,published_version int);
create table zhiban_assessment.publications(tenant_id uuid,id uuid,submission_id uuid,version int,feedback text,score_points int,max_points int);
create table zhiban_curriculum.outlines(tenant_id uuid,offering_id uuid,published jsonb,publication_no int);
insert into zhiban_academic.courses values ('${tenantId}','${course}','${teacher}','PUBLISHED','C');
insert into zhiban_academic.terms values ('${tenantId}','${term}','T');
insert into zhiban_academic.course_versions values ('${tenantId}','${course}',1,'A','B');
insert into zhiban_academic.offerings values ('${tenantId}','${offering}','${course}',1,'${term}','1','test','OPEN',10,1);
insert into zhiban_academic.enrollments values ('${tenantId}','${enroll}','${offering}','${membershipId}','ACTIVE',1,null);
insert into zhiban_learning.activities values ('${tenantId}','${activity}','${offering}','PUBLISHED','TEXT_RESPONSE',1);
insert into zhiban_learning.activity_versions values ('${tenantId}','${activity}',1,'Z',1000,true);
insert into zhiban_learning.attempts values ('${tenantId}','${attempt}','${offering}','${activity}','${membershipId}',1,'${enroll}',1,2,3,2,'private','IN_PROGRESS');`);
    const tx = new WorkspacePgTransaction(c);
    await c.query(`create schema zhiban_learner;create schema zhiban_identity;create role zhiban_academic_runtime;
create function zhiban_identity.current_tenant_id() returns uuid language sql as $$select '${tenantId}'::uuid$$;
create unique index en on zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id);
alter table zhiban_learning.activity_versions add column offering_id uuid default '${offering}';
create unique index av on zhiban_learning.activity_versions(tenant_id,activity_id,version,offering_id);
create index lt on zhiban_learning.attempts(tenant_id,activity_id,membership_id);
create index act on zhiban_learning.activities(tenant_id,offering_id);
create index e on zhiban_academic.enrollments(tenant_id,membership_id,offering_id);`);
    await c.query(
      require('fs').readFileSync(
        'lib/zhiban/infrastructure/learner/postgres/migrations/0002_personal_schedule.sql',
        'utf8',
      ),
    );
    const learner = {
      tenantId,
      membershipId,
      now: 50,
      grants: [
        { roleCode: 'STUDENT', scopeKind: 'SELF', scopeId: null, validFrom: 0, validUntil: null },
      ],
    };
    await c.query(
      require('fs').readFileSync(
        'lib/zhiban/infrastructure/learner/postgres/migrations/0003_activity_support.sql',
        'utf8',
      ),
    );
    await c.query(require('fs').readFileSync(
      'lib/zhiban/infrastructure/learner/postgres/migrations/0011_context_support.sql','utf8'));
    await c.query(
      'ALTER TABLE zhiban_academic.assignments ADD COLUMN id uuid;GRANT USAGE ON SCHEMA zhiban_learner,zhiban_academic,zhiban_learning,zhiban_identity TO zhiban_academic_runtime;GRANT SELECT,UPDATE ON ALL TABLES IN SCHEMA zhiban_academic,zhiban_learning TO zhiban_academic_runtime;SET ROLE zhiban_academic_runtime',
    );
    const prof = {
      ...learner,
      membershipId: teacher,
      grants: [
        {
          roleCode: 'TEACHER',
          scopeKind: 'COURSE',
          scopeId: course,
          validFrom: 0,
          validUntil: null,
        },
      ],
    };
    const tutor = { ...prof, membershipId: other };
    await c.query('RESET ROLE');
    await c.query("insert into zhiban_academic.assignments values($1,$2,$3,'ACTIVE',0,null,$4)", [
      tenantId,
      offering,
      other,
      id(),
    ]);
    await c.query('SET ROLE zhiban_academic_runtime');
    const key = { offering, activity, version: 1 },
      apply = (who, action, fields = {}) => tx.support(who, { ...key, action, ...fields });
    const { token } = await apply(learner, 'CONTEXT');
    const request = await apply(learner, 'SEND', { token, difficulty: null, message: 'ask' });
    const { id: rid } = request;
    const detail = async () => apply(prof, 'DETAIL', { id: rid });
    assert.equal((await detail()).request.state, 'PENDING');
    const list = { kind: 'inbox', q: '', offering: null, after: null, limit: 10, state: 'OPEN' };
    assert.equal((await tx.read(tutor, list)).rows.length, 1);
    assert.equal((await apply(tutor, 'DETAIL', { id: rid })).request.state, 'PENDING');
    await assert.rejects(tx.read(tutor, { ...list, kind: 'templates', offering }));
    await c.query("update zhiban_academic.assignments set status='REMOVED'");
    assert.equal((await tx.read(tutor, list)).rows.length, 0);
    await assert.rejects(
      apply(tutor, 'REPLY', { ...request, message: 'removed', strategy: 'PLAN', nextStep: 'read' }),
    );
    console.log(
      'PG16 PASS assigned tutor can read but cannot author templates; removed tutor loses list and reply access',
    );

    await assert.rejects(apply({ ...learner, membershipId: other }, 'DETAIL', { id: rid }));
    await assert.rejects(apply({ ...prof, grants: [] }, 'DETAIL', { id: rid }));
    await apply(prof, 'REPLY', {
      ...request,
      message: 'steps',
      strategy: 'PLAN',
      nextStep: 'read',
    });
    await assert.rejects(
      apply(prof, 'REPLY', { ...request, message: 'double', strategy: 'PLAN', nextStep: 'read' }),
    );
    await apply(learner, 'RECEIVED', { id: rid, revision: 2 });
    const row = await detail();
    await assert.rejects(
      apply(prof, 'CLOSE', { id: rid, revision: 3, token: row.token, message: 'premature' }),
    );
    await apply(learner, 'ADOPTED', { id: rid, revision: 3 });
    await c.query('update zhiban_learning.attempts SET revision=3');
    const current = await detail();
    assert(current.request.facts.studied && !current.request.facts.resolved);
    await apply(prof, 'CLOSE', {
      id: rid,
      revision: 4,
      token: current.token,
      message: 'practice verified',
    });
    await c.query('RESET ROLE');
    await c.query('insert into zhiban_learning.submissions values($1,$2,$3,1,$4,90)', [
      tenantId,
      id(),
      attempt,
      'later',
    ]);
    await c.query('SET ROLE zhiban_academic_runtime');
    const closed = await detail();
    assert(
      closed.request.state === 'CLOSED' &&
        !closed.request.facts.submitted &&
        closed.submitted === null,
    );
    assert.equal((await tx.read(prof, { ...list, q: 'CLOSED' })).rows.length, 1);
    assert.equal((await tx.read(prof, list)).rows.length, 0);
    console.log('PG16 PASS evidence frozen at teacher closure despite a later submission');
    await assert.rejects(c.query('delete from zhiban_learner.support_steps'));
    assert.equal(
      (await c.query('select count(*) as n from zhiban_learner.support_steps')).rows[0].n,
      '5',
    );
    await c.query(
      'RESET ROLE; create or replace function zhiban_identity.current_tenant_id() returns uuid language sql as $$select null::uuid$$; SET ROLE zhiban_academic_runtime',
    );
    assert.equal((await c.query('select * from zhiban_learner.support_steps')).rowCount, 0);
    console.log(
      'PG16 PASS learner 0002 + 0003, scoped opening/reply/adoption/closure, duplicate, grant, premature close, append-only and tenant RLS',
    );
  } finally {
    await c.end();
  }
})();
TS
)"
