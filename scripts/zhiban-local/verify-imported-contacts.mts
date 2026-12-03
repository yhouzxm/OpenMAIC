import { ProfilePgTransaction } from '@/lib/zhiban/infrastructure/profile/postgres/transaction';
import type { AcademicActor } from '@/lib/zhiban/domain/academic/model';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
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
} from '@/lib/zhiban/domain/identity';
import { tenantScopeContext } from '@/lib/zhiban/application/identity/ports/tenant-context';
import { Argon2PasswordHasher } from '@/lib/zhiban/infrastructure/identity/credentials/argon2-password-hasher';
import { LocalCompromisedPasswordScreening } from '@/lib/zhiban/infrastructure/identity/credentials/password-screening';
import { verifierMaterial } from '@/lib/zhiban/infrastructure/identity/credentials/verifier-material';
const root = await mkdtemp(join(tmpdir(), 'zhiban-contacts-pg16-')),
  data = join(root, 'data'),
  socket = join(root, 'socket'),
  bin = '/usr/lib/postgresql/16/bin',
  port = 56834;
const pools: Pool[] = [];
let started = false;
const run = (n: string, a: string[]) => execFileSync(join(bin, n), a, { stdio: 'pipe' });
const pool = (user: string) => {
  const p = new Pool({ host: socket, port, database: 'postgres', user, max: 3 });
  pools.push(p);
  return p;
};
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
  const admin = pool('postgres');
  assert.equal(
    Math.floor(
      Number((await admin.query('SHOW server_version_num')).rows[0].server_version_num) / 10000,
    ),
    16,
  );
  for (const f of ['bootstrap-roles.pg16.sql', 'bootstrap-bridge-roles.pg16.sql'])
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
      'postgres',
      '-f',
      'lib/zhiban/infrastructure/identity/postgres/' + f,
    ]);
  await admin.query(
    'CREATE ROLE zhiban_academic_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',
  );
  for (const ctx of ['identity', 'academic', 'profile', 'onboarding', 'account-opening']) {
    const dir = `lib/zhiban/infrastructure/${ctx}/postgres/migrations`;
    for (const f of (await readdir(dir)).filter((n) => n.endsWith('.sql')).sort()) {
      const sql = await readFile(join(dir, f), 'utf8');
      await admin.query('BEGIN');
      try {
        await admin.query('SET LOCAL ROLE zhiban_identity_owner');
        await admin.query(sql);
        await admin.query(
          `INSERT INTO zhiban_${ctx.replaceAll('-', '_')}.schema_migrations(version,checksum) VALUES($1,$2)`,
          [f.slice(0, 4), createHash('sha256').update(sql).digest('hex')],
        );
        await admin.query('COMMIT');
      } catch (e) {
        await admin.query('ROLLBACK');
        throw e;
      }
    }
  }
  const ids = new IdentityIds(),
    control = pool('zhiban_control_runtime'),
    runtime = pool('zhiban_runtime'),
    academic = pool('zhiban_academic_runtime'),
    tenant = ids.nextTenantId(),
    foreign = ids.nextTenantId(),
    at = instant(Date.now()),
    user = ids.nextUserId(),
    other = ids.nextUserId();
  const tenants = new PostgresTenantRepository(control),
    users = new PostgresIdentityRepository(control),
    members = new PostgresMembershipRepository(runtime);
  for (const t of [tenant, foreign])
    await tenants.create(Tenant.create(t, 'summary-' + t.slice(-8), '隔离证件摘要测试', at));
  for (const u of [user, other]) await users.create(User.create(u, at));
  const gid = ids.nextRoleGrantId(),
    mid = ids.nextMembershipId(),
    grant = RoleGrant.create({
      id: gid,
      roleCode: 'TENANT_ADMIN',
      scope: tenantScope(),
      createdAt: at,
      validFrom: at,
      validUntil: null,
    });
  await members.create(
    tenantScopeContext(tenant),
    Membership.create({ id: mid, userId: user, tenantId: tenant, now: at }).activatePending({
      expectedAuthorizationVersion: 0,
      now: at,
      approvedGrants: [grant],
    }),
  );
  await control.query('INSERT INTO zhiban_account_opening.delegations VALUES($1,$2,$3,true,1)', [
    tenant,
    mid,
    gid,
  ]);
  const hasher = new Argon2PasswordHasher(
    new LocalCompromisedPasswordScreening(['test-compromised']),
  );
  const verifier = verifierMaterial(await hasher.hash(randomBytes(32).toString('base64url'))),
    login = 'summary-' + tenant.slice(-8),
    mask = '1101**********1234';
  const invoke = async (p: Pool, args: unknown[]) => {
    const c = await p.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query(
        'SELECT zhiban_account_opening.import_user($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS state',
        args,
      );
      await c.query('COMMIT');
      return r.rows[0];
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  };
  const args = () => [
    tenant,
    user,
    login,
    '摘要测试学生',
    'STUDENT',
    verifier,
    ids.nextUserId(),
    ids.nextMembershipId(),
    ids.nextRoleGrantId(),
    ids.nextCredentialId(),
    mask,
    '13800000000',
    'teacher@example.edu',
  ];
  await invoke(control, args());
  const snapshot = async () => {
    const r = await admin.query(
      'SELECT d.imported_phone,d.imported_email,d.identity_type,d.identity_number_mask,d.revision::text,s.generation::text,s.active_credential_id FROM zhiban_profile.directory_records d JOIN zhiban_account_opening.imported_accounts a ON a.tenant_id=d.tenant_id AND a.member_id=d.membership_id JOIN zhiban_identity.credential_slots s ON s.user_id=a.user_id WHERE a.tenant_id=$1 AND a.login=$2',
      [tenant, login],
    );
    return r.rows[0];
  };
  const first = await snapshot();
  assert.equal(first.identity_number_mask, mask);
  assert.equal(first.identity_type, '身份证');
  assert.equal(first.imported_phone, '13800000000');
  assert.equal(first.imported_email, 'teacher@example.edu');
  await Promise.all([invoke(control, args()), invoke(control, args())]);
  assert.deepEqual(await snapshot(), first);
  for (const [index, value, code] of [
    [0, foreign, '42501'],
    [1, other, '42501'],
    [10, '1101**********9999', '23505'],
    [10, '110101200001011234', '42501'],
    [11, 'bad', '22023'],
    [12, 'invalid', '22023'],
    [11, '13900000000', '23505'],
  ] as const) {
    const v = args();
    v[index] = value;
    await assert.rejects(
      invoke(control, v),
      (e: unknown) => (e as { code?: string }).code === code,
    );
  }
  await assert.rejects(
    invoke(academic, args()),
    (e: unknown) => (e as { code?: string }).code === '42501',
  );
  const target = (
    await admin.query(
      'SELECT member_id FROM zhiban_account_opening.imported_accounts WHERE tenant_id=$1 AND login=$2',
      [tenant, login],
    )
  ).rows[0].member_id;
  const reader = await academic.connect(),
    identityReader = await runtime.connect();
  try {
    for (const q of [reader, identityReader]) {
      await q.query('BEGIN');
      await q.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
    }
    const actor: AcademicActor = {
      tenantId: tenant,
      membershipId: mid,
      userId: user,
      now: Number(at),
      expiresAt: Number(at) + 60000,
      grants: [
        {
          roleCode: 'TENANT_ADMIN',
          scopeKind: 'TENANT',
          scopeId: null,
          validFrom: Number(at),
          validUntil: null,
        },
      ],
    };
    const tx = new ProfilePgTransaction(reader, identityReader),
      query = { q: login, state: 'ACTIVE', role: 'ALL', limit: 20, after: null };
    let page = await tx.members(actor, query);
    assert.equal(page.rows[0].phone, '13800000000');
    assert.equal(page.rows[0].email, 'teacher@example.edu');
    await reader.query(
      "INSERT INTO zhiban_profile.profiles(tenant_id,membership_id,display_name,email,qq,wechat,bio,updated_at) VALUES($1,$2,'联系人','personal@example.edu','','','',$3)",
      [tenant, target, Number(at)],
    );
    page = await tx.members(actor, query);
    assert.equal(page.rows[0].email, 'personal@example.edu');
    const own = await tx.own({ ...actor, membershipId: target });
    assert('phone' in own && 'email' in own);
    assert.equal(own.phone, '13800000000');
    assert.equal(own.email, 'personal@example.edu');
    await reader.query(
      "UPDATE zhiban_profile.profiles SET email='' WHERE tenant_id=$1 AND membership_id=$2",
      [tenant, target],
    );
    assert.equal((await tx.members(actor, query)).rows[0].email, 'teacher@example.edu');
    const row = (await tx.members(actor, query)).rows[0];
    const directory = {
      type: 'SAVE_DIRECTORY' as const,
      membershipId: target,
      formalName: row.formalName,
      studentNo: row.studentNo,
      employeeNo: row.employeeNo,
    };
    const saved = await tx.execute(
      actor,
      { ...directory, revision: row.revision, documentType: '护照' },
      'document-type-passport',
    );
    const passport = (await tx.members(actor, query)).rows[0];
    assert.equal(passport.identityType, '护照');
    assert.equal(passport.identityNumberMask, '');
    const legacy = await tx.execute(
      actor,
      { ...directory, revision: saved.revision },
      'document-type-legacy-save',
    );
    assert.equal((await tx.members(actor, query)).rows[0].identityType, '护照');
    await tx.execute(
      actor,
      { ...directory, revision: legacy.revision, documentType: '身份证' },
      'document-type-id-card',
    );
    const restored = (await tx.members(actor, query)).rows[0];
    assert.equal(restored.identityType, '身份证');
    assert.equal(restored.identityNumberMask, mask);
  } finally {
    await reader.query('ROLLBACK');
    await identityReader.query('ROLLBACK');
    reader.release();
    identityReader.release();
  }
  const c = await academic.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
    assert.equal(
      (
        await c.query(
          'SELECT identity_number_mask FROM zhiban_profile.directory_records WHERE membership_id=$1',
          [target],
        )
      ).rows[0].identity_number_mask,
      mask,
    );
    await assert.rejects(
      c.query(
        "UPDATE zhiban_profile.directory_records SET imported_phone='' WHERE membership_id=$1",
        [target],
      ),
      (e: unknown) => (e as { code?: string }).code === '42501',
    );
    await c.query('ROLLBACK');
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id',$1,true)", [foreign]);
    assert.equal(
      (
        await c.query(
          'SELECT identity_number_mask FROM zhiban_profile.directory_records WHERE membership_id=$1',
          [target],
        )
      ).rowCount,
      0,
    );
    await c.query('ROLLBACK');
  } finally {
    c.release();
  }
  await control.query(
    'UPDATE zhiban_account_opening.delegations SET enabled=false,revision=revision+1 WHERE tenant_id=$1 AND member_id=$2',
    [tenant, mid],
  );
  await assert.rejects(
    invoke(control, args()),
    (e: unknown) => (e as { code?: string }).code === '42501',
  );
  assert.deepEqual(await snapshot(), first);
  console.log(
    JSON.stringify({
      status: 'PASS',
      major: 16,
      scope: 'OWNED_FRESH_BUSINESS_SUBSET_AND_REAL_RESTRICTED_ROLES_NOT_HTTP',
      summaryPersisted: true,
      contactsPersisted: true,
      adminProjectionAndOwnFallback: true,
      personalEmailPreserved: true,
      contactConflictAndMalformedDenied: true,
      repeatAndConcurrentImportStable: true,
      passwordUnchanged: true,
      foreignActorAndTenantDenied: true,
      revokedDelegationDenied: true,
      conflictingMaskDenied: true,
      rawNumberDenied: true,
      ordinaryDirectoryWriteDenied: true,
      rlsIsolation: true,
    }),
  );
} finally {
  await Promise.all(pools.map((p) => p.end()));
  if (started) run('pg_ctl', ['-D', data, '-m', 'smart', '-t', '10', '-w', 'stop']);
  await rm(root, { recursive: true, force: true });
}
