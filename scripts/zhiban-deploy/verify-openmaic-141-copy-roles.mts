/** Exercises the real Identity and workbench HTTP handlers without starting a host. */
import assert from 'node:assert/strict';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';
import { createIdentityComposition } from '@/lib/zhiban/infrastructure/identity/composition/root';
import { createIdentityHttp } from '@/lib/zhiban/infrastructure/identity/http/adapter';
import { IdentitySafeQueries } from '@/lib/zhiban/application/identity/use-cases/safe-queries';
import { PostgresAcademicStore } from '@/lib/zhiban/infrastructure/academic/postgres/store';
import { WorkspaceService } from '@/lib/zhiban/application/workspace/service';
import { AcademicService } from '@/lib/zhiban/application/academic/service';
import { ManagementService } from '@/lib/zhiban/application/management/service';
import { createWorkspaceHttp } from '@/lib/zhiban/infrastructure/workspace/http';
import { createManagementHttp } from '@/lib/zhiban/infrastructure/management/http';

const [root, pg, configPath, accountsPath, extra] = process.argv.slice(2);
assert.equal(extra, undefined);
assert.match(root, /^\/tmp\/zhiban-141-rehearsal-[A-Za-z0-9]+$/);
assert.ok(pg === '16' || pg === '18');
for (const path of [root, join(root, 'pg' + pg), join(root, 'pg' + pg, 'socket')]) {
  const info = await lstat(path);
  assert.ok(info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & 0o077));
  assert.equal(await realpath(path), path);
}
for (const path of [configPath, accountsPath]) {
  const info = await lstat(path);
  assert.ok(info.isFile() && info.uid === process.getuid?.() && !(info.mode & 0o077));
  assert.equal(await realpath(path), path);
}
const database = pg === '16' ? 'zhiban_trial_content_disposable' : 'zhiban_fresh_business';
const raw = JSON.parse(await readFile(configPath, 'utf8'));
const i = raw.composition ?? raw.identity;
const cfg = {
  ...i,
  admission: { ...i.admission, hmacKey: Buffer.from(i.admission.hmacKey, 'hex') },
  membership: null,
  operator: null,
};
const records = JSON.parse(await readFile(accountsPath, 'utf8'));
const tenant = new URL(records.workspace ?? records.urls.workspace).searchParams.get('space');
assert.ok(tenant && /^[0-9a-f-]{36}$/.test(tenant));
assert.deepEqual(records.accounts.map((account: { role: string }) => account.role).sort(), [
  'ADMIN',
  'STUDENT',
  'TEACHER',
]);
const pools: Pool[] = [];
const pool = (user: string) => {
  const p = new Pool({
    host: join(root, 'pg' + pg, 'socket'),
    port: 56740 + Number(pg),
    database,
    user,
    max: 2,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  pools.push(p);
  return p;
};
try {
  const admin = pool('postgres');
  const identity = (
    await admin.query(
      "SELECT current_setting('data_directory') AS path,current_setting('listen_addresses') AS listen",
    )
  ).rows[0];
  assert.deepEqual(identity, { path: join(root, 'pg' + pg, 'data'), listen: '' });
  const auth = pool('zhiban_auth_runtime'),
    identityPool = pool('zhiban_runtime'),
    control = pool('zhiban_control_runtime');
  const c = await createIdentityComposition({ auth, tenant: identityPool, control }, cfg);
  const facade = createIdentityHttp(
    async () => ({
      ...c,
      queries: new IdentitySafeQueries({
        passwordState: (h) => c.security.passwordState(h),
        member: async () => {
          throw Error('Out of scope');
        },
        consentContext: async () => {
          throw Error('Out of scope');
        },
      }),
    }),
    { origin: cfg.origin, concurrentRequests: 8, bodyTimeoutMs: 3000, retryAfterSeconds: 1 },
  );
  const store = new PostgresAcademicStore(
    pool('zhiban_academic_runtime'),
    pool('zhiban_bridge_runtime'),
    identityPool,
    c.security.bridgeSecurity(),
  );
  const workspace = createWorkspaceHttp(new WorkspaceService(store), c.security, cfg.origin);
  const management = createManagementHttp(
    new AcademicService(store),
    new ManagementService(store),
    c.security,
    cfg.origin,
  );
  const host = new URL(cfg.origin).host;
  const request = (path: string, cookie?: string, data?: unknown) =>
    new Request(cfg.origin + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        host,
        'x-zhiban-request': 'identity-v1',
        'x-zhiban-client-ip': '127.0.0.1',
        ...(cookie ? { cookie } : {}),
        ...(data ? { origin: cfg.origin, 'content-type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  const results = [];
  for (const account of records.accounts) {
    const login = await facade.handle(
      request('/api/zhiban/identity/login', undefined, {
        userId: account.userId,
        password: account.password,
      }),
    );
    assert.equal(login.status, 200, 'login ' + account.role);
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const courses = await workspace(
      request('/api/zhiban/workspace/' + tenant + '/courses', cookie),
    );
    const office = await management(
      request('/api/zhiban/management/' + tenant + '/courses', cookie),
    );
    if (account.role === 'ADMIN') assert.equal(office.status, 200, 'admin courses');
    else {
      assert.equal(courses.status, 200, 'course workbench ' + account.role);
      assert.equal(office.status, 403, 'management isolation ' + account.role);
      const body = await courses.json();
      assert.ok(JSON.stringify(body).includes('试用课程'), 'Expected trial course is visible');
    }
    results.push({
      role: account.role,
      login: login.status,
      courses: courses.status,
      management: office.status,
    });
  }
  console.log(
    JSON.stringify({
      evidenceOrigin: 'LOCAL',
      major: Number(pg),
      scope: 'RECOVERED_IDENTITY_AND_WORKSPACE_HTTP_HANDLERS',
      results,
    }),
  );
} finally {
  await Promise.all(pools.map((p) => p.end()));
}
