/** Restored local PG18 copy only: never creates acceptance identities in 3489. */
import assert from 'node:assert/strict';
import { readFile, writeFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { request } from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import { Pool } from 'pg';
import { chromium, expect } from '@playwright/test';
import { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';
import { verifyPbl } from './verify-pbl';

const [runtimeFile, stageInput] = process.argv.slice(2);
const stage = await realpath(resolve(stageInput));
const config = JSON.parse(await readFile(runtimeFile, 'utf8'));
assert(stage.startsWith('/home/zxm/.local/state/zhiban-pbl-three-'));
assert.equal(config.stateDirectory, join(stage, 'shadow/instance'));
assert.equal(config.origin, 'https://127.0.0.1:3497');
assert.equal(config.connections.auth.port, 56779);
assert.equal(config.profileFile, join(stage, 'source-profile-final.json'));
const data = join(stage, 'shadow/cluster/data');
assert.equal(await realpath(data), data);
const pid = (await readFile(join(data, 'postmaster.pid'), 'utf8')).split('\n');
assert.equal(pid[1], data);
assert.equal(pid[3], '56779');
const pools: Pool[] = [];
const ca = await readFile(config.connections.auth.caFile);
const certificate = new X509Certificate(await readFile(config.tls.certificateFile));
const spki = createHash('sha256')
  .update(certificate.publicKey.export({ type: 'spki', format: 'der' }))
  .digest('base64');
const browser = await chromium.launch({ args: ['--ignore-certificate-errors-spki-list=' + spki] });
const call: Parameters<typeof prepareProductionTeaching>[0]['call'] = (
  path,
  body,
  cookie,
  extra = {},
) =>
  new Promise((done, reject) => {
    const req = request(
      config.origin + path,
      {
        ca,
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'x-zhiban-request': 'identity-v1',
          ...(body === undefined
            ? {}
            : { origin: config.origin, 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
          ...extra,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () =>
          done({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString(),
            cookie: response.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
          }),
        );
      },
    );
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(Error('Installed copy request timed out')));
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
const pool = (role: string, database: string) => {
  const p = new Pool({
    host: join(stage, 'shadow/cluster/socket'),
    port: 56779,
    database,
    user: role,
    connectionTimeoutMillis: 5000,
    statement_timeout: 30000,
  });
  pools.push(p);
  return p;
};
try {
  const checks: string[] = [];
  for (const mode of ['RESILIENCE', 'STUDY']) {
    process.env.ZHIBAN_VERIFY_SUPPORT_ONLY = '1';
    process.env.ZHIBAN_VERIFY_RESILIENCE = mode === 'RESILIENCE' ? '1' : '0';
    process.env.ZHIBAN_VERIFY_STUDY = mode === 'STUDY' ? '1' : '0';
    const prepared = await prepareProductionTeaching({
      pool,
      database: config.databases.business,
      browser,
      origin: config.origin,
      call,
      extraStudents: 3,
    });
    for (const [actor, role] of [
      [prepared.actors[4], 'ADMIN'],
      [prepared.actors[0], 'TEACHER'],
      [prepared.actors[1], 'STUDENT'],
    ] as const) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(config.origin + '/zhiban');
        await page.getByLabel('账号', { exact: true }).fill(actor.uid);
        await page.getByLabel('密码', { exact: true }).fill(actor.password);
        await page.getByRole('button', { name: '登录', exact: true }).click();
        if (role === 'ADMIN')
          await expect(page.getByRole('heading', { name: '教务管理', exact: true })).toBeVisible();
        else
          await expect(
            page.getByRole('link', { name: '试用课程：机电入门', exact: true }),
          ).toBeVisible();
      } finally {
        await context.close();
      }
    }
    await verifyPbl(prepared);
    checks.push(
      ...prepared.records
        .filter((r) => /support|resilience|study/i.test(r))
        .map((r) => r.replace('real PG16/Identity', 'installed PG18/Identity')),
    );
    const prefix = mode === 'RESILIENCE' ? 'zhiban-resilience' : 'zhiban-study';
    for (const name of ['result.json', 'teacher.png', 'student.png'])
      await writeFile(
        join(stage, mode.toLowerCase() + '-' + name),
        await readFile('/tmp/' + prefix + '-' + name),
        { mode: 0o600 },
      );
  }
  await writeFile(
    join(stage, 'installed-copy-result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        origin: config.origin,
        postgresMajor: 18,
        scope:
          'Actual 3489 backup restored; synthetic identities and teaching writes only in isolated copy',
        roles: ['TENANT_ADMIN', 'TEACHER', 'STUDENT'],
        checks,
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600 },
  );
  console.log('INSTALLED_PG18_COPY_THREE_PACKAGE_JOURNEY_PASS');
} finally {
  await browser.close();
  await Promise.all(pools.map((p) => p.end()));
}
