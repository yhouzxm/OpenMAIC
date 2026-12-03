import { AccountOpening } from '@/lib/zhiban/infrastructure/account-opening/service';
import { IdentityAuthentication } from '@/lib/zhiban/infrastructure/identity/composition/authentication';
import {
  SharedAdmission,
  observedTransport,
  purposes,
  admissionPolicyDigest,
  type AdmissionConfig,
} from '@/lib/zhiban/infrastructure/identity/composition/admission';
import { PostgresCredentialRepository } from '@/lib/zhiban/infrastructure/identity/postgres/repositories/credential';
import { PostgresSessionRepository } from '@/lib/zhiban/infrastructure/identity/postgres/repositories/session';
import { SessionCsrfPolicy } from '@/lib/zhiban/infrastructure/identity/sessions/browser-security';
import { bearerForCookie } from '@/lib/zhiban/infrastructure/identity/sessions/session-material';
import { adminPasswordHttp } from '@/lib/zhiban/infrastructure/identity/admin-password/http';
import { observeOperation } from '@/lib/zhiban/infrastructure/identity/composition/refusals';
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
const major = Number(process.env.ZHIBAN_TEST_PG_MAJOR || '16');
assert([16, 18].includes(major));
const root = await mkdtemp(join(tmpdir(), `zhiban-admin-password-pg${major}-`)),
  data = join(root, 'data'),
  socket = join(root, 'socket'),
  bin = process.env.ZHIBAN_TEST_PG_BIN || '/usr/lib/postgresql/16/bin',
  port = major === 16 ? 56840 : 56841;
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
    major,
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
      major === 18
        ? 'docs/v2/candidates/pg18-provider-v1/' + f.replace('pg16', 'pg18')
        : 'lib/zhiban/infrastructure/identity/postgres/' + f,
    ]);
  await admin.query(
    'CREATE ROLE zhiban_academic_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',
  );
  for (const ctx of ['identity', 'academic', 'profile', 'onboarding', 'account-opening']) {
    const dir = `lib/zhiban/infrastructure/${ctx}/postgres/migrations`;
    for (const f of (await readdir(dir))
      .filter((n) => n.endsWith('.sql') && n !== '0013_sms_recovery.sql')
      .sort()) {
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
  const initial = 'Synthetic-sms-start-password!';
  const verifier = verifierMaterial(await hasher.hash(initial)),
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
  const verdicts = Object.fromEntries(
    purposes.map((purpose) => {
      const manifest = {
        purpose,
        environment_ref: 'synthetic',
        approval_ref: 'synthetic-only',
        created_at: '0',
        window_ms: '3600000',
        global_limit: '1000',
        ip_limit: purpose === 'INITIAL_PROVISION' ? null : '1000',
        locator_limit: purpose === 'INITIAL_PROVISION' ? null : '1000',
        pair_limit: purpose === 'INITIAL_PROVISION' ? null : '1000',
        user_limit: purpose === 'LOGIN' ? null : '1000',
        max_buckets: '10000',
      };
      return [purpose, { manifest, digest: admissionPolicyDigest(manifest) }];
    }),
  );
  for (const [purpose, { manifest: m, digest }] of Object.entries(verdicts)) {
    await control.query(
      `INSERT INTO zhiban_identity.admission_policies(purpose,policy_digest,approval_ref,environment_ref,created_at,
     window_ms,global_limit,ip_limit,locator_limit,pair_limit,user_limit,max_buckets)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        purpose,
        digest,
        m.approval_ref,
        m.environment_ref,
        m.created_at,
        m.window_ms,
        m.global_limit,
        m.ip_limit,
        m.locator_limit,
        m.pair_limit,
        m.user_limit,
        m.max_buckets,
      ],
    );
    await control.query('INSERT INTO zhiban_identity.admission_gate(purpose) VALUES($1)', [
      purpose,
    ]);
  }
  const auth = pool('zhiban_auth_runtime');
  const origin = 'http://synthetic.example',
    ip = '127.0.0.1',
    transport = observedTransport(ip);
  let hashCut: (() => Promise<void>) | null = null;
  const security = await IdentityAuthentication.create(
    auth,
    new PostgresSessionRepository(auth),
    new PostgresCredentialRepository(auth),
    {
      hash: async (password) => {
        const result = await hasher.hash(password);
        const cut = hashCut;
        hashCut = null;
        if (cut) await cut();
        return result;
      },
      verify: (password, verifier) => hasher.verify(password, verifier),
      needsRehash: (verifier) => hasher.needsRehash(verifier),
      rehashVerified: (password, verifier) => hasher.rehashVerified(password, verifier),
    },
    new SharedAdmission(auth, {
      environment: 'synthetic',
      approvalRef: 'synthetic-only',
      hmacKey: randomBytes(32),
      policyDigests: Object.fromEntries(
        Object.entries(verdicts).map(([p, v]) => [p, v.digest]),
      ) as AdmissionConfig['policyDigests'],
    }),
    new SessionCsrfPolicy(origin, false),
    ids,
  );
  const credentials = new PostgresCredentialRepository(auth);
  for (const id of [user, other])
    await credentials.createPassword(
      id,
      ids.nextCredentialId(),
      await hasher.hash(initial),
      instant(Date.now()),
      {
        actor: { kind: 'USER', userId: id },
        requestId: ids.nextCommandId(),
        reason: 'ADMIN_REQUEST',
      },
    );
  const systemGrant = ids.nextRoleGrantId();
  await control.query(
    'INSERT INTO zhiban_identity.system_admin_grants(grant_id,user_id,created_at,valid_from) VALUES($1,$2,$3,$3)',
    [systemGrant, other, at],
  );
  const loginAs = async (id: string, password = initial) => {
    const issued = await security.login(id, password, transport, ids.nextCommandId());
    assert.equal(issued.status, 'ISSUED');
    if (issued.status !== 'ISSUED') throw Error('Synthetic login failed');
    const token = bearerForCookie(issued.bearer),
      handle = await security.authenticate(token);
    assert(handle);
    return { token, handle, csrf: await security.csrfToken(handle) };
  };
  const operator = await loginAs(other),
    institutionAdmin = await loginAs(user);
  const target = (
    await admin.query(
      'SELECT user_id,member_id FROM zhiban_account_opening.imported_accounts WHERE login=$1',
      [login],
    )
  ).rows[0];
  const opening = new AccountOpening(
    control,
    security,
    randomBytes(32),
    pool('zhiban_academic_runtime'),
  );
  const access = await opening.execute(operator.handle, tenant, { type: 'STATUS' });
  const organization = (access as { organization: string }).organization;
  const alternateLogin = 'passport-' + tenant.slice(-8);
  const alternatePassword = 'Synthetic-passport-credential!';
  const openWithPassport = {
    type: 'CREATE_ORDINARY_USER',
    mode: 'DIRECT',
    revision: null,
    row: {
      organization,
      name: '模拟护照开户',
      loginName: alternateLogin,
      role: '学生',
      status: '正常',
      identityType: '护照',
      initialPassword: alternatePassword,
      phone: '13900000001',
    },
  };
  const opened = await opening.execute(operator.handle, tenant, openWithPassport);
  assert.equal((opened as { rows: { state: string }[] }).rows[0].state, 'CLAIMED');
  await loginAs(alternateLogin, alternatePassword);
  const savedDocument = (
    await admin.query(
      'SELECT d.document_type, d.identity_number_mask FROM zhiban_profile.directory_records d JOIN zhiban_account_opening.imported_accounts a ON a.tenant_id=d.tenant_id AND a.member_id=d.membership_id WHERE a.tenant_id=$1 AND a.login=$2',
      [tenant, alternateLogin],
    )
  ).rows[0];
  assert.deepEqual(savedDocument, { document_type: '护照', identity_number_mask: '' });
  await assert.rejects(
    opening.execute(operator.handle, tenant, {
      ...openWithPassport,
      row: { ...openWithPassport.row, initialPassword: 'Different-passport-credential!' },
    }),
    { code: '23505' },
  );
  await loginAs(alternateLogin, alternatePassword);
  await assert.rejects(
    opening.execute(operator.handle, tenant, {
      ...openWithPassport,
      row: { ...openWithPassport.row, identityType: '身份证' },
    }),
    { code: 'INVALID_INPUT' },
  );
  const studentSessions = [await loginAs(login), await loginAs(login)];
  const http = adminPasswordHttp(security, origin);
  const call = (
    tenantId: string,
    memberId: string,
    actor = operator,
    value?: object,
    source = origin,
    csrf = actor.csrf,
  ) =>
    http(
      new Request(`${origin}/api/zhiban/admin-password/${tenantId}/${memberId}`, {
        method: value ? 'POST' : 'GET',
        headers: {
          'x-zhiban-request': 'identity-v1',
          cookie: 'zhiban_session_http=' + actor.token,
          ...(value
            ? { 'content-type': 'application/json', origin: source, 'x-zhiban-csrf': csrf }
            : {}),
        },
        ...(value ? { body: JSON.stringify(value) } : {}),
      }),
      ip,
    );
  const status = async (expected: number, r: Promise<Response>) => {
    const response = await r;
    assert.equal(response.status, expected, await response.clone().text());
    return response;
  };
  const snapshot = async () =>
    (
      await admin.query(
        'SELECT repository_revision::text,security_epoch::text,generation::text FROM zhiban_identity.credential_slots WHERE user_id=$1',
        [target.user_id],
      )
    ).rows[0];
  const foreignMember = ids.nextMembershipId();
  await members.create(
    tenantScopeContext(foreign),
    Membership.create({
      id: foreignMember,
      userId: target.user_id,
      tenantId: foreign,
      now: instant(Date.now()),
    }).activatePending({
      expectedAuthorizationVersion: 0,
      now: instant(Date.now()),
      approvedGrants: [
        RoleGrant.create({
          id: ids.nextRoleGrantId(),
          roleCode: 'STUDENT',
          scope: tenantScope(),
          createdAt: at,
          validFrom: at,
          validUntil: null,
        }),
      ],
    }),
  );
  await status(200, call(foreign, foreignMember));
  await status(403, call(foreign, foreignMember, institutionAdmin));
  const before = await snapshot();
  assert.equal((await (await status(200, call(tenant, target.member_id))).json()).revision, '1');
  await status(403, call(foreign, target.member_id));
  await status(200, call(tenant, target.member_id, institutionAdmin));
  await status(403, call(tenant, target.member_id, studentSessions[0]));
  await status(403, call(tenant, mid)); // TENANT_ADMIN target
  const newPassword = 'Synthetic-admin-reset-password!';
  await status(
    403,
    call(
      tenant,
      target.member_id,
      operator,
      { revision: '1', password: newPassword },
      'http://foreign.example',
    ),
  );
  await status(
    403,
    call(
      tenant,
      target.member_id,
      operator,
      { revision: '1', password: newPassword },
      origin,
      'wrong',
    ),
  );
  await status(400, call(tenant, target.member_id, operator, { revision: '1', password: 'short' }));
  await status(
    403,
    call(foreign, target.member_id, operator, { revision: '1', password: newPassword }),
  );
  await status(
    403,
    call(foreign, foreignMember, institutionAdmin, { revision: '1', password: newPassword }),
  );
  assert.deepEqual(await snapshot(), before);
  // Institution-admin authority is checked again after genuine KDF, with no delegation dependency.
  hashCut = async () => {
    const loaded = await members.findById(tenantScopeContext(tenant), mid);
    assert(loaded);
    await members.save(
      tenantScopeContext(tenant),
      loaded.value.revokeGrant({
        expectedAuthorizationVersion: loaded.value.authorizationVersion,
        now: instant(Date.now()),
        grantId: gid,
      }),
      loaded.revision,
    );
  };
  await status(
    403,
    call(tenant, target.member_id, institutionAdmin, { revision: '1', password: newPassword }),
  );
  await status(403, call(tenant, target.member_id, institutionAdmin));
  assert.deepEqual(await snapshot(), before);
  const restoredAdminGrant = ids.nextRoleGrantId(),
    restoredAt = instant(Date.now());
  const revokedAdmin = await members.findById(tenantScopeContext(tenant), mid);
  assert(revokedAdmin);
  await members.save(
    tenantScopeContext(tenant),
    revokedAdmin.value.grantRole({
      expectedAuthorizationVersion: revokedAdmin.value.authorizationVersion,
      now: restoredAt,
      approvedGrant: RoleGrant.create({
        id: restoredAdminGrant,
        roleCode: 'TENANT_ADMIN',
        scope: tenantScope(),
        createdAt: restoredAt,
        validFrom: restoredAt,
        validUntil: null,
      }),
    }),
    revokedAdmin.revision,
  );
  await status(200, call(tenant, target.member_id, institutionAdmin));
  // Authority revoked after form read AND while genuine hashing is in flight.
  hashCut = async () => {
    await control.query(
      'UPDATE zhiban_identity.system_admin_grants SET revoked_at=$2,repository_revision=repository_revision+1 WHERE grant_id=$1',
      [systemGrant, Date.now()],
    );
  };
  await status(
    403,
    call(tenant, target.member_id, operator, { revision: '1', password: newPassword }),
  );
  await status(403, call(tenant, target.member_id));
  assert.deepEqual(await snapshot(), before);
  const newGrant = ids.nextRoleGrantId();
  await control.query(
    'INSERT INTO zhiban_identity.system_admin_grants(grant_id,user_id,created_at,valid_from) VALUES($1,$2,$3,$3)',
    [newGrant, other, Date.now()],
  );
  // No privilege upgrade through SET ROLE or direct SQL by CONTROL/business runtime.
  await assert.rejects(
    control.query('SELECT zhiban_account_opening.admin_password_target($1,$2,$3)', [
      other,
      tenant,
      target.member_id,
    ]),
    (e: unknown) => (e as { code: string }).code === '42501',
  );
  // Once the fence has admitted the reset, grant revocation serializes until transaction end.
  const fence = await auth.connect(),
    revoker = await admin.connect();
  try {
    await fence.query('BEGIN');
    assert.equal(
      (
        await fence.query('SELECT zhiban_account_opening.admin_password_target($1,$2,$3) AS id', [
          other,
          tenant,
          target.member_id,
        ])
      ).rows[0].id,
      target.user_id,
    );
    await revoker.query("SET lock_timeout='200ms'");
    await assert.rejects(
      revoker.query(
        'UPDATE zhiban_identity.system_admin_grants SET revoked_at=$2,repository_revision=repository_revision+1 WHERE grant_id=$1',
        [newGrant, Date.now()],
      ),
      (e: unknown) => (e as { code: string }).code === '55P03',
    );
    await fence.query('ROLLBACK');
    await fence.query('BEGIN');
    assert.equal(
      (
        await fence.query('SELECT zhiban_account_opening.admin_password_target($1,$2,$3) AS id', [
          user,
          tenant,
          target.member_id,
        ])
      ).rows[0].id,
      target.user_id,
    );
    await assert.rejects(
      revoker.query('UPDATE zhiban_identity.role_grants SET revoked_at=$2 WHERE grant_id=$1', [
        restoredAdminGrant,
        Date.now(),
      ]),
      (e: unknown) => (e as { code: string }).code === '55P03',
    );
    await fence.query('ROLLBACK');
  } finally {
    fence.release();
    await revoker.query('RESET lock_timeout');
    revoker.release();
  }
  // A failure after credential writes but before audit completion rolls everything back.
  await admin.query(`CREATE FUNCTION public.reject_reset_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.event_type='CREDENTIAL_REPLACED' THEN RAISE EXCEPTION 'Synthetic audit failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER synthetic_reset_audit BEFORE INSERT ON zhiban_identity.audit_events FOR EACH ROW EXECUTE FUNCTION public.reject_reset_audit()`);
  await status(
    503,
    call(tenant, target.member_id, operator, { revision: '1', password: newPassword }),
  );
  assert.deepEqual(await snapshot(), before);
  await loginAs(login);
  await admin.query(
    'DROP TRIGGER synthetic_reset_audit ON zhiban_identity.audit_events; DROP FUNCTION public.reject_reset_audit()',
  );
  // Concurrent submissions from independently authenticated sessions: one CAS winner.
  const race = await Promise.all([
    call(tenant, target.member_id, operator, { revision: '1', password: newPassword }),
    call(tenant, target.member_id, institutionAdmin, {
      revision: '1',
      password: newPassword + '2',
    }),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const winningPassword = race[0].status === 200 ? newPassword : newPassword + '2';
  const winningActor = race[0].status === 200 ? other : user;
  assert.deepEqual(await snapshot(), {
    repository_revision: '2',
    security_epoch: '2',
    generation: '2',
  });
  for (const old of studentSessions) {
    assert.equal((await observeOperation(() => security.authenticate(old.token))).ok, false);
    const own = await observeOperation(() => security.me(old.handle));
    assert.equal(own.ok, false);
  }
  assert.equal(
    (await security.login(login, initial, transport, ids.nextCommandId())).status,
    'REJECTED',
  );
  await loginAs(login, winningPassword);
  await status(
    409,
    call(tenant, target.member_id, operator, { revision: '1', password: newPassword + '3' }),
  );
  const priorNewSession = await loginAs(login, winningPassword);
  await status(
    200,
    call(tenant, target.member_id, institutionAdmin, { revision: '2', password: newPassword }),
  );
  assert.deepEqual(await snapshot(), {
    repository_revision: '3',
    security_epoch: '3',
    generation: '3',
  });
  assert.equal(
    (await observeOperation(() => security.authenticate(priorNewSession.token))).ok,
    false,
  );
  if (winningPassword !== newPassword)
    assert.equal(
      (await security.login(login, winningPassword, transport, ids.nextCommandId())).status,
      'REJECTED',
    );
  await loginAs(login, newPassword);
  // A teacher uses the same path; no platform/institution-admin account may be reset.
  const teacherLogin = login + '-teacher',
    teacherUser = ids.nextUserId(),
    teacherMember = ids.nextMembershipId();
  await control.query(
    'UPDATE zhiban_account_opening.delegations SET role_grant_id=$3,revision=revision+1 WHERE tenant_id=$1 AND member_id=$2',
    [tenant, mid, restoredAdminGrant],
  );
  await invoke(control, [
    tenant,
    user,
    teacherLogin,
    '重置验证教师',
    'TEACHER',
    verifier,
    teacherUser,
    teacherMember,
    ids.nextRoleGrantId(),
    ids.nextCredentialId(),
    mask,
    '13900000000',
    'reset@example.edu',
  ]);
  await control.query(
    'UPDATE zhiban_account_opening.delegations SET enabled=false,revision=revision+1 WHERE tenant_id=$1 AND member_id=$2',
    [tenant, mid],
  );
  const oldTeacher = await loginAs(teacherLogin);
  await status(
    200,
    call(tenant, teacherMember, institutionAdmin, { revision: '1', password: newPassword }),
  );
  assert.equal((await observeOperation(() => security.authenticate(oldTeacher.token))).ok, false);
  await loginAs(teacherLogin, newPassword);
  // A target promoted to management in another tenant cannot be reset through this tenant.
  const adminMember = ids.nextMembershipId();
  await members.create(
    tenantScopeContext(foreign),
    Membership.create({
      id: adminMember,
      userId: teacherUser,
      tenantId: foreign,
      now: instant(Date.now()),
    }).activatePending({
      expectedAuthorizationVersion: 0,
      now: instant(Date.now()),
      approvedGrants: [
        RoleGrant.create({
          id: ids.nextRoleGrantId(),
          roleCode: 'TENANT_ADMIN',
          scope: tenantScope(),
          createdAt: at,
          validFrom: at,
          validUntil: null,
        }),
      ],
    }),
  );
  await status(403, call(tenant, teacherMember));
  await status(
    403,
    call(tenant, teacherMember, institutionAdmin, {
      revision: '2',
      password: newPassword + 'blocked',
    }),
  );
  const events = (
    await admin.query(
      "SELECT actor_user_id,subject_user_id,reason,event_payload FROM zhiban_identity.audit_events WHERE event_type='CREDENTIAL_REPLACED' ORDER BY event_id",
    )
  ).rows;
  assert.equal(events.length, 3);
  assert.equal(events[0].actor_user_id, winningActor);
  assert.equal(events[1].actor_user_id, user);
  assert.equal(events[2].actor_user_id, user);
  for (const event of events) {
    assert([other, user].includes(event.actor_user_id));
    assert.equal(event.reason, 'ADMIN_REQUEST');
    assert.equal(Object.keys(event.event_payload).length, 6);
    assert(!JSON.stringify(event).includes('password'));
  }
  console.log(
    JSON.stringify({
      status: 'PASS',
      evidenceOrigin: 'LOCAL',
      major,
      scope: 'OWNED_DISPOSABLE_CLUSTER_REAL_HTTP_HANDLER_AND_RESTRICTED_ROLES',
      studentAndTeacherReset: true,
      passportOpeningAndLogin: true,
      foreignTenantSubstitutionDenied: true,
      institutionAdminOwnTeacherAndStudentReset: true,
      institutionResetIndependentOfOpeningDelegation: true,
      institutionAdminForeignInstitutionDenied: true,
      ordinaryMemberDenied: true,
      institutionAdminRevokedDuringKdfDenied: true,
      institutionAdminGrantRevocationSerialized: true,
      administrativeTargetsDenied: true,
      csrfAndOriginDenied: true,
      revokedDuringKdfDenied: true,
      grantRevocationSerialized: true,
      concurrentResetOneWinner: true,
      systemAndInstitutionAdminRace: true,
      staleRetryDenied: true,
      allOldSessionsInvalid: true,
      oldPasswordRejected: true,
      newPasswordLogin: true,
      atomicAudit: true,
      auditFailureRollback: true,
    }),
  );
} finally {
  await Promise.all(pools.map((p) => p.end()));
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  await rm(root, { recursive: true, force: true });
}
