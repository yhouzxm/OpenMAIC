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
import { SmsRecovery } from '@/lib/zhiban/infrastructure/identity/sms-recovery/service';
import { smsRecoveryHttp } from '@/lib/zhiban/infrastructure/identity/sms-recovery/http';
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
const root = await mkdtemp(join(tmpdir(), 'zhiban-sms-pg16-')),
  data = join(root, 'data'),
  socket = join(root, 'socket'),
  bin = '/usr/lib/postgresql/16/bin',
  port = 56838;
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
  const origin = 'https://synthetic.example',
    ip = '127.0.0.1',
    transport = observedTransport(ip);
  const storageKey = randomBytes(32);
  const admission = new SharedAdmission(auth, {
    environment: 'synthetic',
    approvalRef: 'synthetic-only',
    hmacKey: randomBytes(32),
    policyDigests: Object.fromEntries(
      Object.entries(verdicts).map(([p, v]) => [p, v.digest]),
    ) as AdmissionConfig['policyDigests'],
  });
  const security = await IdentityAuthentication.create(
    auth,
    new PostgresSessionRepository(auth),
    new PostgresCredentialRepository(auth),
    hasher,
    admission,
    new SessionCsrfPolicy(origin),
    ids,
    storageKey,
  );
  const issued = await security.login(login, initial, transport, ids.nextCommandId());
  assert.equal(issued.status, 'ISSUED');
  if (issued.status !== 'ISSUED') throw Error('fixture login rejected');
  const token = bearerForCookie(issued.bearer);
  assert.equal(
    (
      await auth.query('SELECT zhiban_account_opening.sms_subject_lock($1) AS ok', [
        issued.identity.userId,
      ])
    ).rows[0].ok,
    true,
  );
  const session = await security.authenticate(token);
  assert(session);
  const csrf = await security.csrfToken(session);
  const delivered: { phone: string; code: string }[] = [];
  const service = new SmsRecovery(auth, security, storageKey, async (phone, code) => {
    delivered.push({ phone, code });
  });
  const http = smsRecoveryHttp(service, security, origin);
  const endpoint = origin + '/api/zhiban/sms-recovery/';
  function call(action: string, data: object, signed = false, source = origin) {
    return http(
      new Request(endpoint + action, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-zhiban-request': 'identity-v1',
          origin: source,
          ...(signed ? { cookie: '__Host-zhiban_session=' + token, 'x-zhiban-csrf': csrf } : {}),
        },
        body: JSON.stringify(data),
      }),
      ip,
    );
  }
  const waitDelivery = () => new Promise<void>((resolve) => setImmediate(resolve));
  const phone = '13800000000';
  assert.equal(
    (await security.login(phone, initial, transport, ids.nextCommandId())).status,
    'REJECTED',
  );
  const directorySecurity = await IdentityAuthentication.create(
    auth,
    new PostgresSessionRepository(auth),
    new PostgresCredentialRepository(auth),
    hasher,
    admission,
    new SessionCsrfPolicy('http://synthetic.example', false),
    ids,
    undefined,
    true,
  );
  const byDirectoryPhone = (identifier: string, password = initial) =>
    directorySecurity.login(identifier, password, transport, ids.nextCommandId());
  const unique = await byDirectoryPhone('+86 138-0000-0000');
  assert.equal(unique.status, 'ISSUED');
  if (unique.status === 'ISSUED') assert.equal(unique.identity.userId, issued.identity.userId);
  assert.equal((await byDirectoryPhone(phone, 'WrongPassword99!')).status, 'REJECTED');
  await assert.rejects(
    runtime.query('SELECT zhiban_account_opening.directory_phone_login($1)', [phone]),
  );
  await assert.rejects(auth.query('SELECT imported_phone FROM zhiban_profile.directory_records'));

  const secondarySecret = 'Synthetic-secondary-password!';
  const secondary = args();
  secondary[2] = login + '-secondary';
  secondary[5] = verifierMaterial(await hasher.hash(secondarySecret));
  await invoke(control, secondary);
  assert.equal((await byDirectoryPhone(phone)).status, 'REJECTED');
  const primaryId = (
    await admin.query(
      'SELECT member_id FROM zhiban_account_opening.imported_accounts WHERE user_id=$1',
      [issued.identity.userId],
    )
  ).rows[0].member_id;
  const key = 'DIRECTORY_PHONE_REVIEW_01';
  await admin.query(
    "INSERT INTO zhiban_profile.student_link_reviews VALUES($1,$2,$3,'SYNTHETIC',repeat('a',64),1)",
    [tenant, key, mid],
  );
  await admin.query(
    'INSERT INTO zhiban_profile.student_link_members VALUES($1,$2,$2,$3),($1,$4,$2,$3)',
    [tenant, primaryId, key, secondary[7]],
  );
  const shared = await byDirectoryPhone(phone);
  assert.equal(shared.status, 'ISSUED');
  if (shared.status === 'ISSUED') assert.equal(shared.identity.userId, issued.identity.userId);
  assert.equal((await byDirectoryPhone(phone, secondarySecret)).status, 'REJECTED');
  await admin.query(
    "INSERT INTO zhiban_profile.student_link_revocations VALUES($1,$2,$3,'SYNTHETIC-REVOKE',1)",
    [tenant, secondary[7], mid],
  );
  assert.equal((await byDirectoryPhone(phone)).status, 'REJECTED');
  const academic = await pool('zhiban_academic_runtime').connect();
  try {
    await academic.query('BEGIN');
    await academic.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
    await academic.query(
      "UPDATE zhiban_profile.directory_records SET directory_phone='' WHERE tenant_id=$1 AND membership_id=$2",
      [tenant, secondary[7]],
    );
    await academic.query('COMMIT');
  } finally {
    academic.release();
  }
  assert.equal((await byDirectoryPhone(phone)).status, 'ISSUED');
  console.log(
    'PASS HTTP directory phone password login, ambiguous/shared/revoked identities, and restricted ACL',
  );
  let res = await call('reset-start', { account: login, phone });
  assert.equal(res.status, 202);
  await waitDelivery();
  assert.equal(delivered.length, 0, 'directory phone must not be a verified factor');
  assert.equal((await call('bind-start', { phone, password: initial })).status, 401);
  assert.equal(
    (await call('reset-start', { account: login, phone }, false, 'https://elsewhere.example'))
      .status,
    403,
  );
  res = await call('bind-start', { phone, password: initial }, true);
  assert.equal(res.status, 202);
  const bind = (await res.json()).challenge;
  await waitDelivery();
  assert.equal(delivered.length, 1);
  const wrong = delivered[0].code === '000000' ? '000001' : '000000';
  assert.equal((await call('bind-finish', { challenge: bind, code: wrong }, true)).status, 400);
  assert.equal(
    (await call('bind-finish', { challenge: bind, code: delivered[0].code }, true)).status,
    204,
  );
  assert.equal(
    (await call('bind-finish', { challenge: bind, code: delivered[0].code }, true)).status,
    400,
  );
  for (const mobile of [phone, '+86' + phone]) {
    const byPhone = await security.login(mobile, initial, transport, ids.nextCommandId());
    assert.equal(byPhone.status, 'ISSUED');
    if (byPhone.status === 'ISSUED') assert.equal(byPhone.identity.userId, issued.identity.userId);
  }
  assert.equal(
    (await security.login(phone, 'WrongPassword99!', transport, ids.nextCommandId())).status,
    'REJECTED',
  );
  console.log('PASS verified mobile login, +86 normalization, and password verification');
  res = await call('reset-start', { account: login, phone });
  assert.equal(res.status, 202);
  const reset = (await res.json()).challenge;
  await waitDelivery();
  assert.equal(delivered.length, 2);
  const replacement = 'Synthetic-sms-reset-password!!';
  const resetRows = await Promise.all([
    call('reset-finish', { challenge: reset, code: delivered[1].code, password: replacement }),
    call('reset-finish', { challenge: reset, code: delivered[1].code, password: replacement }),
  ]);
  assert.deepEqual(resetRows.map((r) => r.status).sort(), [204, 400]);
  await assert.rejects(
    security.authenticate(token),
    (error: unknown) => (error as { code?: string }).code === 'CONFLICT',
  );
  assert.equal(
    (await security.login(login, initial, transport, ids.nextCommandId())).status,
    'REJECTED',
  );
  assert.equal(
    (await security.login(login, replacement, transport, ids.nextCommandId())).status,
    'ISSUED',
  );
  // The fourth send in the same phone window is admitted to the same public shape without a delivery.
  res = await call('reset-start', { account: login, phone });
  assert.equal(res.status, 202);
  await waitDelivery();
  assert.equal(delivered.length, 2);
  await admin.query('DELETE FROM zhiban_account_opening.sms_admissions'); // Advance fixture admission window.
  const expired = (await (await call('reset-start', { account: login, phone })).json()).challenge;
  await waitDelivery();
  assert.equal(delivered.length, 3);
  await admin.query('UPDATE zhiban_account_opening.sms_challenges SET expires_at=1 WHERE id=$1', [
    expired,
  ]);
  assert.equal(
    (
      await call('reset-finish', {
        challenge: expired,
        code: delivered[2].code,
        password: replacement,
      })
    ).status,
    400,
  );
  const exhausted = (await (await call('reset-start', { account: login, phone })).json()).challenge;
  await waitDelivery();
  assert.equal(delivered.length, 4);
  const badCode = delivered[3].code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++)
    assert.equal(
      (await call('reset-finish', { challenge: exhausted, code: badCode, password: replacement }))
        .status,
      400,
    );
  assert.equal(
    (
      await call('reset-finish', {
        challenge: exhausted,
        code: delivered[3].code,
        password: replacement,
      })
    ).status,
    400,
  );
  const disabled = smsRecoveryHttp(service, security, 'http://synthetic.example');
  const capability = await disabled(
    new Request('http://synthetic.example/api/zhiban/sms-recovery/status', {
      headers: { 'x-zhiban-request': 'identity-v1' },
    }),
    ip,
  );
  assert.deepEqual(await capability.json(), { enabled: false });
  assert.equal(
    (
      await admin.query(
        "SELECT count(*)::int AS n FROM zhiban_identity.audit_events WHERE event_type='CREDENTIAL_REPLACED' AND reason='ACCOUNT_RECOVERY'",
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (await auth.query('SELECT zhiban_account_opening.sms_subject_lock($1) AS ok', [user])).rows[0]
      .ok,
    false,
  );
  await assert.rejects(runtime.query('SELECT * FROM zhiban_account_opening.sms_phones'));
  console.log('SMS_RECOVERY_PG16_PASS');
} finally {
  await Promise.all(pools.map((p) => p.end()));
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  await rm(root, { recursive: true, force: true });
}
