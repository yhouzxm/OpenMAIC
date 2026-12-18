/** LOCAL owned disposable PG16/PG18 authorization probe. Never accepts an external database. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Pool, type PoolClient } from 'pg';
import { v7 } from 'uuid';
import { installFreshBusinessSchema } from '@/lib/zhiban/infrastructure/production/business-schema';
import { IdentityIds } from '@/lib/zhiban/infrastructure/identity/composition/ids';
import { PostgresIdentityRepository } from '@/lib/zhiban/infrastructure/identity/postgres/repositories/user';
import { PostgresTenantRepository } from '@/lib/zhiban/infrastructure/identity/postgres/repositories/tenant';
import { PostgresMembershipRepository } from '@/lib/zhiban/infrastructure/identity/postgres/repositories/membership';
import {
  User,
  Tenant,
  Membership,
  RoleGrant,
  instant,
  tenantScope,
  selfScope,
  courseScope,
  courseId,
  membershipId,
} from '@/lib/zhiban/domain/identity';
import { tenantScopeContext } from '@/lib/zhiban/application/identity/ports/tenant-context';
import { AssessmentPgTransaction } from '@/lib/zhiban/infrastructure/assessment/postgres/transaction';
import { assessmentCommand } from '@/lib/zhiban/domain/assessment/model';
import { AcademicPgTransaction } from '@/lib/zhiban/infrastructure/academic/postgres/store';
import { academicCommand } from '@/lib/zhiban/domain/academic/model';
import { LearningPgTransaction } from '@/lib/zhiban/infrastructure/learning/postgres/transaction';
import { CurriculumPgTransaction } from '@/lib/zhiban/infrastructure/curriculum/postgres/transaction';
import { WorkspacePgTransaction } from '@/lib/zhiban/infrastructure/workspace/postgres/transaction';
import { learningCommand } from '@/lib/zhiban/domain/learning/model';
import { type AcademicActor } from '@/lib/zhiban/domain/academic/model';
import {
  teacherRelationshipPublicProfile,
  PostgresTeacherRelationships,
} from '@/lib/zhiban/infrastructure/teaching/postgres/relationships';
const bin = process.env.ZHIBAN_TEACHER_PG_BIN ?? '';
assert.ok(bin?.startsWith('/'), 'Explicit local PostgreSQL binary directory required');
const version = execFileSync(join(bin, 'postgres'), ['--version'], { encoding: 'utf8' });
const major = Number(/PostgreSQL\) (16|18)\./.exec(version)?.[1]);
assert.ok(major === 16 || major === 18);
const root = await mkdtemp(join(tmpdir(), 'zhiban-teacher-roles-'));
const data = join(root, 'data'),
  socket = join(root, 'socket'),
  database = 'zhiban_teacher_roles_test',
  port = 56781;
const pools: Pool[] = [];
const pool = (user: string, db = database) => {
  const p = new Pool({
    host: socket,
    port,
    user,
    database: db,
    max: 3,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
  });
  pools.push(p);
  return p;
};
const run = (tool: string, args: string[]) =>
  execFileSync(join(bin, tool), args, { stdio: 'pipe' });
const psql = (file: string) =>
  run('psql', [
    '-X',
    '-v',
    'ON_ERROR_STOP=1',
    '-h',
    socket,
    '-p',
    String(port),
    '-U',
    'postgres',
    '-d',
    database,
    '-f',
    file,
  ]);
let started = false;
const checks: string[] = [];
try {
  await mkdir(socket, { mode: 0o700 });
  run('initdb', [
    '-D',
    data,
    '-U',
    'postgres',
    '--auth-local=trust',
    '--auth-host=reject',
    '--encoding=UTF8',
    '--no-locale',
  ]);
  run('pg_ctl', [
    '-D',
    data,
    '-l',
    join(root, 'pg.log'),
    '-o',
    `-p ${port} -k ${socket} -c listen_addresses=''`,
    '-w',
    'start',
  ]);
  started = true;
  await pool('postgres', 'postgres').query(`CREATE DATABASE ${database}`);
  const admin = pool('postgres');
  if (major === 16) {
    for (const file of ['bootstrap-roles.pg16.sql', 'bootstrap-bridge-roles.pg16.sql'])
      psql('lib/zhiban/infrastructure/identity/postgres/' + file);
    await admin.query(
      'CREATE ROLE zhiban_academic_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
    );
    await admin.query(
      'CREATE ROLE zhiban_autograde_worker LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
    );
  } else {
    for (const file of ['bootstrap-roles.pg18.sql', 'bootstrap-bridge-roles.pg18.sql'])
      psql('docs/v2/candidates/pg18-provider-v1/' + file);
    psql('lib/zhiban/infrastructure/production/service-roles.sql');
  }
  await installFreshBusinessSchema(pool('zhiban_migrator'), major);
  const ids = new IdentityIds(),
    at = instant(Date.now()),
    tenant = ids.nextTenantId();
  await new PostgresTenantRepository(pool('zhiban_control_runtime')).create(
    Tenant.create(tenant, 'teacher-test', '授权隔离验证', at),
  );
  const actors: AcademicActor[] = [];
  for (let i = 0; i < 4; i++) {
    const uid = ids.nextUserId(),
      mid = ids.nextMembershipId();
    await new PostgresIdentityRepository(pool('zhiban_control_runtime')).create(
      User.create(uid, at),
    );
    const grant = RoleGrant.create({
      id: ids.nextRoleGrantId(),
      roleCode: i === 3 ? 'STUDENT' : 'TEACHER',
      scope: i === 3 ? selfScope() : tenantScope(),
      createdAt: at,
      validFrom: at,
      validUntil: null,
    });
    const membership = Membership.create({
      id: mid,
      userId: uid,
      tenantId: tenant,
      now: at,
    }).activatePending({ expectedAuthorizationVersion: 0, now: at, approvedGrants: [grant] });
    await new PostgresMembershipRepository(pool('zhiban_runtime')).create(
      tenantScopeContext(tenant),
      membership,
    );
    actors.push({
      tenantId: tenant,
      membershipId: mid,
      userId: uid,
      grants: [
        {
          roleCode: i === 3 ? 'STUDENT' : 'TEACHER',
          scopeKind: i === 3 ? 'SELF' : 'TENANT',
          scopeId: null,
          validFrom: Number(at),
          validUntil: null,
        },
      ],
      now: Number(at),
      expiresAt: Number(at) + 600000,
    });
  }
  const [owner, tutor, outsider, student] = actors,
    course = v7(),
    offering = v7(),
    term = v7(),
    assignment = v7();
  await admin.query(
    "INSERT INTO zhiban_academic.courses(tenant_id,id,code,name,description,owner_membership_id,status,published_version,created_at,updated_at) VALUES($1,$2,'COURSE','课程','',$3,'PUBLISHED',1,$4,$4)",
    [tenant, course, owner.membershipId, at],
  );
  await admin.query("INSERT INTO zhiban_academic.course_versions VALUES($1,$2,1,'课程','',$3,$4)", [
    tenant,
    course,
    owner.membershipId,
    at,
  ]);
  await admin.query(
    "INSERT INTO zhiban_academic.terms(tenant_id,id,code,name,starts_on,ends_on) VALUES($1,$2,'TERM','学期','2026-01-01','2026-12-31')",
    [tenant, term],
  );
  await admin.query(
    "INSERT INTO zhiban_academic.offerings(tenant_id,id,course_id,course_version,term_id,code,name,capacity,status) VALUES($1,$2,$3,1,$4,'OFFERING','教学班',20,'OPEN')",
    [tenant, offering, course, term],
  );
  await admin.query(
    "INSERT INTO zhiban_academic.assignments(tenant_id,id,offering_id,membership_id,status,valid_from) VALUES($1,$2,$3,$4,'ACTIVE',$5)",
    [tenant, assignment, offering, tutor.membershipId, at],
  );
  const business = pool('zhiban_academic_runtime'),
    bridge = pool('zhiban_bridge_runtime');
  const tx = async <T,>(p: Pool, work: (c: PoolClient) => Promise<T>) => {
    const c = await p.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
      const value = await work(c);
      await c.query('COMMIT');
      return value;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  };
  await tx(business, async (c) => {
    const l = new LearningPgTransaction(c);
    assert.equal((await l.authorAccess(owner, offering)).teacherRole, 'RESPONSIBLE');
    assert.equal((await l.access(tutor, offering, 'TEACHER')).teacherRole, 'TUTOR');
    await assert.rejects(l.authorAccess(tutor, offering), /FORBIDDEN/);
    await assert.rejects(l.access(outsider, offering, 'TEACHER'), /FORBIDDEN/);
    await assert.rejects(l.authorAccess({ ...owner, grants: [] }, offering), /FORBIDDEN/);
    await assert.rejects(l.authorAccess({ ...owner, tenantId: v7() }, offering), /FORBIDDEN/);
    await assert.rejects(
      l.authorAccess(
        { ...owner, grants: [{ ...owner.grants[0], scopeKind: 'COURSE', scopeId: v7() }] },
        offering,
      ),
      /FORBIDDEN/,
    );
    const workspace = new WorkspacePgTransaction(c);
    const query = {
      kind: 'courses' as const,
      offering: null,
      q: '',
      state: 'ALL' as const,
      limit: 20,
      after: null,
    };
    assert.equal((await workspace.read(owner, query)).rows[0].can_manage_content, true);
    assert.equal((await workspace.read(tutor, query)).rows[0].teacher_role, 'TUTOR');
    const outline = new CurriculumPgTransaction(c);
    await assert.rejects(
      outline.execute(
        tutor,
        offering,
        { type: 'SAVE_OUTLINE', revision: '1', chapters: [] },
        v7(),
        new Set(),
      ),
      /FORBIDDEN/,
    );
    assert.equal((await outline.read(tutor, offering)).canManageContent, false);
    await assert.rejects(
      l.execute(
        tutor,
        offering,
        learningCommand({
          type: 'CREATE_ACTIVITY',
          title: '禁止',
          prompt: '禁止',
          deadlineAt: null,
          allowResubmit: true,
          maxAttempts: 2,
        }),
        v7(),
      ),
      /FORBIDDEN/,
    );
  });
  checks.push(
    'responsible owner without assignment; tutor read; absent/revoked/wrong-scope/cross-tenant denial; workspace capabilities; outline/activity write denial',
  );
  const identityRuntime = pool('zhiban_runtime');
  await tx(identityRuntime, (identity) =>
    tx(business, async (c) => {
      const academic = new AcademicPgTransaction(
        c,
        identity,
        owner,
        new Map(actors.map((a) => [a.membershipId, true])),
        c,
      );
      for (const [member, revision] of [
        [tutor.membershipId, '1'],
        [owner.membershipId, '2'],
      ]) {
        await academic.execute(
          owner,
          academicCommand({
            type: 'ASSIGN_COURSE_TEACHER',
            id: course,
            revision,
            ownerMembershipId: member,
          }),
          v7(),
        );
        const row = (
          await c.query(
            'SELECT status,published_version,owner_membership_id FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2',
            [tenant, course],
          )
        ).rows[0];
        assert.equal(row.status, 'PUBLISHED');
        assert.equal(row.published_version, 1);
        assert.equal(row.owner_membership_id, member);
      }
    }),
  );
  await assert.rejects(
    tx(business, (c) =>
      new AcademicPgTransaction(c, c, owner, new Map(), c).execute(
        owner,
        academicCommand({ type: 'DELETE_COURSE', id: course, revision: '3' }),
        v7(),
      ),
    ),
    (e: unknown) => (e as { code?: string }).code === '23503',
  );
  checks.push(
    'assign responsible teacher without changing publication; referenced course delete rejected',
  );
  const draft = await tx(business, (c) =>
    new LearningPgTransaction(c).execute(
      owner,
      offering,
      learningCommand({
        type: 'CREATE_ACTIVITY',
        title: '作业',
        prompt: '请作答',
        deadlineAt: null,
        allowResubmit: true,
        maxAttempts: 2,
      }),
      v7(),
    ),
  );
  await tx(business, (c) =>
    new LearningPgTransaction(c).execute(
      owner,
      offering,
      learningCommand({ type: 'PUBLISH_ACTIVITY', id: draft.id, revision: '1' }),
      v7(),
    ),
  );
  checks.push('responsible teacher creates and publishes activity');
  const enrollment = v7();
  await admin.query(
    "INSERT INTO zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id,status,valid_from) VALUES($1,$2,$3,$4,'ACTIVE',$5)",
    [tenant, enrollment, offering, student.membershipId, at],
  );
  const attempt = await tx(business, (c) =>
    new LearningPgTransaction(c).execute(
      student,
      offering,
      learningCommand({ type: 'START_ATTEMPT', id: draft.id, expectedVersion: '1' }),
      v7(),
    ),
  );
  const submitted = await tx(business, (c) =>
    new LearningPgTransaction(c).execute(
      student,
      offering,
      learningCommand({ type: 'SUBMIT', id: attempt.id, revision: '1', answer: '学生真实提交' }),
      v7(),
    ),
  );
  const grade = await tx(business, (c) =>
    new AssessmentPgTransaction(c).execute(
      tutor,
      offering,
      assessmentCommand({
        type: 'SAVE_GRADE',
        submissionId: submitted.submissionId,
        revision: null,
        score: '85',
        maxScore: '100',
        feedback: '辅导教师批改',
      }),
      v7(),
    ),
  );
  await tx(business, (c) =>
    new AssessmentPgTransaction(c).execute(
      tutor,
      offering,
      assessmentCommand({
        type: 'PUBLISH_GRADE',
        submissionId: submitted.submissionId,
        revision: grade.revision,
      }),
      v7(),
    ),
  );
  checks.push('student submits; tutorial teacher saves and publishes grade');

  for (const actor of [owner, tutor])
    await tx(bridge, async (c) => {
      const r = await c
        .query('SELECT * FROM zhiban_content.lock_business_context($1,NULL,$2,$3,$4)', [
          tenant,
          offering,
          actor.membershipId,
          'TEACHER_WRITE',
        ])
        .catch((e) => {
          assert.equal(actor, tutor);
          assert.equal(e.code, '42501');
          return null;
        });
      if (actor === owner) assert.equal(r?.rows[0].relationship_id, course);
    });
  checks.push('restricted Bridge helper allows responsible teacher and denies tutor');
  const runtime = pool('zhiban_runtime'),
    pin = await teacherRelationshipPublicProfile(admin);
  const loader = await PostgresTeacherRelationships.create(runtime, pin);
  const scopedGrant = RoleGrant.create({
    id: ids.nextRoleGrantId(),
    roleCode: 'TEACHER',
    scope: courseScope(courseId(course)),
    createdAt: at,
    validFrom: at,
    validUntil: null,
  });
  assert.equal(
    await tx(runtime, (c) =>
      loader.verify(c, tenant, membershipId(owner.membershipId), scopedGrant),
    ),
    true,
  );

  checks.push('helper body, owner, policies and ACL fingerprint attested');
  // Owner changes wait for authorized operations; new calls re-read current owner.
  const lock = await business.connect(),
    competing = await admin.connect();
  try {
    await lock.query('BEGIN');
    await lock.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
    await new LearningPgTransaction(lock).authorAccess(owner, offering);
    await competing.query("SET lock_timeout='150ms'");
    await assert.rejects(
      competing.query(
        'UPDATE zhiban_academic.courses SET owner_membership_id=$3,revision=revision+1 WHERE tenant_id=$1 AND id=$2',
        [tenant, course, tutor.membershipId],
      ),
      (e: unknown) => (e as { code?: string }).code === '55P03',
    );
    await lock.query('COMMIT');
    await competing.query(
      'UPDATE zhiban_academic.courses SET owner_membership_id=$3,revision=revision+1 WHERE tenant_id=$1 AND id=$2',
      [tenant, course, tutor.membershipId],
    );
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
    competing.release();
  }
  await tx(business, async (c) => {
    const l = new LearningPgTransaction(c);
    await assert.rejects(l.authorAccess(owner, offering), /FORBIDDEN/);
    assert.equal((await l.authorAccess(tutor, offering)).canManageContent, true);
  });
  assert.equal(
    await tx(runtime, (c) =>
      loader.verify(c, tenant, membershipId(owner.membershipId), scopedGrant),
    ),
    false,
  );
  await admin.query(
    'UPDATE zhiban_academic.courses SET owner_membership_id=$3 WHERE tenant_id=$1 AND id=$2',
    [tenant, course, owner.membershipId],
  );
  await admin.query(
    "UPDATE zhiban_academic.assignments SET status='ENDED',valid_until=$3,revision=revision+1 WHERE tenant_id=$1 AND id=$2",
    [tenant, assignment, Number(at) + 1],
  );
  await tx(business, async (c) => {
    await assert.rejects(
      new LearningPgTransaction(c).access(tutor, offering, 'TEACHER'),
      /FORBIDDEN/,
    );
  });
  checks.push(
    'owner-change lock barrier; former owner denied; new owner allowed; withdrawn tutor denied',
  );
  const originalLinks = (
    await admin.query(
      `SELECT
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM zhiban_learning.attempts x WHERE tenant_id=$1) AS attempts,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM zhiban_learning.submissions x WHERE tenant_id=$1) AS submissions,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM zhiban_academic.enrollments x WHERE tenant_id=$1) AS enrollments,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY version) FROM zhiban_academic.course_versions x WHERE tenant_id=$1) AS versions`,
      [tenant],
    )
  ).rows[0];
  const commands: Record<string, unknown>[] = [];
  for (const [table, id, code] of [
    ['courses', course, '00023'],
    ['terms', term, '2026SPR'],
    ['offerings', offering, '33008040002301'],
  ]) {
    const row = (
      await admin.query(
        `SELECT *,revision::text,starts_on::text,ends_on::text FROM zhiban_academic.terms WHERE tenant_id=$1 AND id=$2`,
        [tenant, term],
      )
    ).rows[0];
    const entity =
      table === 'terms'
        ? row
        : (
            await admin.query(
              `SELECT *,revision::text FROM zhiban_academic.${table} WHERE tenant_id=$1 AND id=$2`,
              [tenant, id],
            )
          ).rows[0];
    const command =
      table === 'courses'
        ? {
            type: 'EDIT_COURSE',
            id,
            revision: entity.revision,
            name: entity.name,
            description: entity.description,
            ownerMembershipId: entity.owner_membership_id,
            code,
          }
        : table === 'terms'
          ? {
              type: 'EDIT_TERM',
              id,
              revision: entity.revision,
              name: entity.name,
              startsOn: entity.starts_on,
              endsOn: entity.ends_on,
              code,
            }
          : {
              type: 'UPDATE_OFFERING',
              id,
              revision: entity.revision,
              name: entity.name,
              capacity: entity.capacity,
              status: entity.status,
              code,
            };
    await tx(business, (c) =>
      new AcademicPgTransaction(c, c, owner, new Map([[owner.membershipId, true]]), c).execute(
        owner,
        academicCommand(command),
        v7(),
      ),
    );
    const current = (
      await admin.query(
        `SELECT *,revision::text FROM zhiban_academic.${table} WHERE tenant_id=$1 AND id=$2`,
        [tenant, id],
      )
    ).rows[0];
    assert.equal(current.code, code);
    assert.equal(current.id, id);
    if (table === 'courses') assert.equal(current.status, 'PUBLISHED');
    await assert.rejects(
      tx(business, (c) =>
        new AcademicPgTransaction(c, c, owner, new Map(), c).execute(
          owner,
          academicCommand(command),
          v7(),
        ),
      ),
      /CONFLICT/,
    );
    commands.push({ ...command, revision: current.revision });
  }
  await tx(business, async (c) => {
    const page = await new WorkspacePgTransaction(c).read(owner, {
      kind: 'courses',
      offering: null,
      q: '00023',
      state: 'ALL',
      limit: 20,
      after: null,
    });
    assert.equal(page.rows[0].course_code, '00023');
    assert.equal(page.rows[0].id, offering);
  });
  const afterLinks = (
    await admin.query(
      `SELECT
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM zhiban_learning.attempts x WHERE tenant_id=$1) AS attempts,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM zhiban_learning.submissions x WHERE tenant_id=$1) AS submissions,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM zhiban_academic.enrollments x WHERE tenant_id=$1) AS enrollments,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY version) FROM zhiban_academic.course_versions x WHERE tenant_id=$1) AS versions`,
      [tenant],
    )
  ).rows[0];
  assert.deepEqual(afterLinks, originalLinks);
  await admin.query(
    "INSERT INTO zhiban_academic.courses(tenant_id,id,code,name,description,status,created_at,updated_at) VALUES($1,$2,'DUP_C','重复验证','','DRAFT',$3,$3)",
    [tenant, v7(), at],
  );
  await admin.query(
    "INSERT INTO zhiban_academic.terms(tenant_id,id,code,name,starts_on,ends_on) VALUES($1,$2,'DUP_T','重复验证','2026-01-01','2026-12-31')",
    [tenant, v7()],
  );
  await admin.query(
    "INSERT INTO zhiban_academic.offerings(tenant_id,id,course_id,course_version,term_id,code,name,capacity,status) VALUES($1,$2,$3,1,$4,'DUP_O','重复验证',20,'OPEN')",
    [tenant, v7(), course, term],
  );
  for (const [index, duplicate] of ['DUP_C', 'DUP_T', 'DUP_O'].entries()) {
    await assert.rejects(
      tx(business, (c) =>
        new AcademicPgTransaction(c, c, owner, new Map([[owner.membershipId, true]]), c).execute(
          owner,
          academicCommand({ ...commands[index], code: duplicate }),
          v7(),
        ),
      ),
      (e: unknown) => (e as { code?: string }).code === '23505',
    );
  }
  const first = await business.connect(),
    second = await business.connect();
  try {
    await first.query('BEGIN');
    await first.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
    await second.query('BEGIN');
    await second.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
    await second.query("SET LOCAL lock_timeout='150ms'");
    const command = { ...commands[2], code: '33008040002302' };
    await new AcademicPgTransaction(first, first, owner, new Map(), first).execute(
      owner,
      academicCommand(command),
      v7(),
    );
    await assert.rejects(
      new AcademicPgTransaction(second, second, owner, new Map(), second).execute(
        owner,
        academicCommand({ ...command, code: '33008040002303' }),
        v7(),
      ),
      (e: unknown) => (e as { code?: string }).code === '55P03',
    );
    await second.query('ROLLBACK');
    await first.query('COMMIT');
    await assert.rejects(
      tx(business, (c) =>
        new AcademicPgTransaction(c, c, owner, new Map(), c).execute(
          owner,
          academicCommand({ ...command, code: '33008040002303' }),
          v7(),
        ),
      ),
      /CONFLICT/,
    );
  } finally {
    await first.query('ROLLBACK');
    await second.query('ROLLBACK');
    first.release();
    second.release();
  }
  checks.push(
    'three codes editable with leading zero preserved; UUID/history/publication retained; duplicates and stale/concurrent edits rejected',
  );
  const unused = v7();
  await admin.query(
    "INSERT INTO zhiban_academic.courses(tenant_id,id,code,name,description,status,created_at,updated_at) VALUES($1,$2,'UNUSED','未使用课程','','DRAFT',$3,$3)",
    [tenant, unused, at],
  );
  await tx(business, (c) =>
    new AcademicPgTransaction(c, c, owner, new Map(), c).execute(
      owner,
      academicCommand({ type: 'DELETE_COURSE', id: unused, revision: '1' }),
      v7(),
    ),
  );
  assert.equal(
    (
      await admin.query('SELECT 1 FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2', [
        tenant,
        unused,
      ])
    ).rowCount,
    0,
  );
  const beforeArchive = (
    await admin.query(
      'SELECT revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2',
      [tenant, course],
    )
  ).rows[0];
  await tx(business, (c) =>
    new AcademicPgTransaction(c, c, owner, new Map(), c).execute(
      owner,
      academicCommand({ type: 'ARCHIVE_COURSE', id: course, revision: beforeArchive.revision }),
      v7(),
    ),
  );
  assert.equal(
    (
      await admin.query('SELECT status FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2', [
        tenant,
        course,
      ])
    ).rows[0].status,
    'ARCHIVED',
  );
  assert.ok(
    (await admin.query('SELECT 1 FROM zhiban_learning.submissions WHERE tenant_id=$1', [tenant]))
      .rowCount,
  );
  checks.push('unused course physically deleted; archive preserves submissions');
  console.log(
    JSON.stringify({
      status: 'PASS',
      evidenceOrigin: 'LOCAL',
      githubActions: false,
      major,
      checks,
    }),
  );
} finally {
  await Promise.all(pools.map((p) => p.end()));
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  await rm(root, { recursive: true, force: true });
}
