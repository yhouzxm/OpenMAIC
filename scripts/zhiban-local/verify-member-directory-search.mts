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
const root = await mkdtemp(join(tmpdir(), 'zhiban-member-search-pg16-')),
  data = join(root, 'data'),
  socket = join(root, 'socket'),
  bin = '/usr/lib/postgresql/16/bin',
  port = 56836;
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
  const expected: string[] = [];
  for (let i = 0; i < 205; i++) {
    const login = 'directory-window-' + String(i).padStart(3, '0'),
      label = i === 204 ? '跨窗口分页名字 窗口末尾姓名' : '跨窗口分页名字 ' + i;
    await invoke(control, [
      tenant,
      user,
      login,
      label,
      'STUDENT',
      verifier,
      ids.nextUserId(),
      ids.nextMembershipId(),
      ids.nextRoleGrantId(),
      ids.nextCredentialId(),
      mask,
      '13800000000',
      'teacher@example.edu',
    ]);
    expected.push(login);
  }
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
        now: Date.now(),
        expiresAt: Date.now() + 60000,
        grants: [
          {
            roleCode: 'TENANT_ADMIN',
            scopeKind: 'TENANT',
            scopeId: null,
            validFrom: Number(at),
            validUntil: null,
          },
        ],
      },
      tx = new ProfilePgTransaction(reader, identityReader);
    const query = { q: '窗口末尾姓名', state: 'ACTIVE', role: 'ALL', limit: 20, after: null };
    const found = await tx.members(actor, query);
    assert.equal(found.rows.length, 1);
    assert.equal(found.rows[0].studentNo, expected.at(-1));
    assert.equal(found.next, null);
    assert.equal((await tx.members(actor, { ...query, role: 'STUDENT' })).rows.length, 1);
    assert.equal((await tx.members(actor, { ...query, role: 'TEACHER' })).rows.length, 0);
    assert.equal((await tx.members(actor, { ...query, q: expected.at(-1)! })).rows.length, 1);
    assert.equal((await tx.members(actor, { ...query, q: '不存在的姓名' })).rows.length, 0);
    const all: string[] = [];
    let after: string | null = null;
    do {
      const page = await tx.members(actor, {
        q: '跨窗口分页名字',
        state: 'ACTIVE',
        role: 'ALL',
        limit: 10,
        after,
      });
      all.push(...page.rows.map((r) => String(r.studentNo)));
      assert(page.next !== after || page.next === null);
      after = page.next;
      assert(all.length <= 205);
    } while (after);
    assert.deepEqual(all, expected);
    assert.equal(new Set(all).size, 205);
    await assert.rejects(
      tx.members({ ...actor, grants: [] }, query),
      (e: unknown) => (e as { code?: string }).code === 'FORBIDDEN',
    );
    for (const q of [reader, identityReader])
      await q.query("SELECT set_config('app.tenant_id',$1,true)", [foreign]);
    assert.equal((await tx.members({ ...actor, tenantId: foreign }, query)).rows.length, 0);
    console.log(
      JSON.stringify({
        status: 'PASS',
        evidenceOrigin: 'LOCAL',
        major: 16,
        scope: 'OWNED_FRESH_PG16_REAL_RESTRICTED_ROLES',
        nameBeyondFirst200: true,
        roleAllAndStudent: true,
        wrongRoleExcluded: true,
        numberSearch: true,
        noMatch: true,
        pagination205WithoutOmissionOrDuplicates: true,
        nonAdminDenied: true,
        foreignTenantIsolated: true,
      }),
    );
  } finally {
    await reader.query('ROLLBACK');
    await identityReader.query('ROLLBACK');
    reader.release();
    identityReader.release();
  }
} finally {
  await Promise.all(pools.map((p) => p.end()));
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  await rm(root, { recursive: true, force: true });
}
