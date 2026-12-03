/** Copy-only upgrade of a hash-pinned, v1.4.1 persistent LOCAL PG16 snapshot. */
import assert from 'node:assert/strict';
import { version as sourceVersion } from '@/package.json';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Pool } from 'pg';
import { ensureAssetSchema } from '@openmaic/storage/asset/pg';
import { applySchemaMigrations } from '@openmaic/storage/pg-migrations';
import { APP_SCHEMA_STORES } from '@/lib/persistence/schema-stores';
import { catalogFingerprint, official141 } from '@/lib/zhiban/infrastructure/openmaic/catalog';
import { expectedSchemaState } from '@/lib/zhiban/infrastructure/openmaic/schema-state';
import { contentProfile } from './content-profile';
import { businessContexts } from '@/lib/zhiban/infrastructure/production/business-schema';
import { issueUpgradedContent150 } from './trial-content';
import { privateEntry, saveSnapshot, snapshotHome } from './persistent-snapshot';
import { privateFile } from './config';

const bin = '/usr/lib/postgresql/16/bin';
const business = 'zhiban_trial_content_disposable';
const nativeDb = 'zhiban_trial_content_native';
const lessonDb = 'zhiban_trial_lesson_native';
const pgPort = 56517;
const oldOrigin = 'https://127.0.0.1:3461';
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const require = createRequire(import.meta.url);
const portable = require(resolve('scripts/zhiban-portable.cjs'));

async function main() {
  assert.equal(sourceVersion, '1.5.0', 'Use the historical v1.5.0 source for this upgrade');
  const [source, pin] = process.argv
    .slice(2)
    .filter((a) => !['--unified-trial', '--v150-shadow'].includes(a));
  assert.ok(process.argv.includes('--unified-trial'));
  assert.ok(!process.env.ZHIBAN_LOCAL_PG_PROFILE && !process.env.DATABASE_URL);
  const output = process.env.ZHIBAN_LOCAL_STATE;
  assert.ok(output && resolve(output) === output && snapshotHome === join(output, 'snapshots'));
  assert.ok(source && resolve(source) === source && /^[a-f0-9]{64}$/.test(pin));
  assert.ok(
    output !== source &&
      !output.startsWith(dirname(source) + '/') &&
      !source.startsWith(output + '/'),
  );
  const snapshot = portable.validateSnapshot(source, pin);
  assert.equal(snapshot.applicationVersion, '1.4.1');
  const root = join(source, 'root');
  const priorBytes = await readFile(join(root, 'content-installation.json'));
  const prior = JSON.parse(priorBytes.toString());
  assert.deepEqual(prior, snapshot.metadata.contentInstallation);
  assert.deepEqual(prior.provider, official141);
  assert.equal(prior.origin, oldOrigin);
  assert.equal(prior.dataDirectory, join(snapshot.originalRoot, 'data'));
  assert.equal(prior.socket, join(snapshot.originalRoot, 'socket'));
  assert.equal(prior.bundlePath, join(snapshot.originalRoot, 'content-client.js'));
  assert.equal(hash(await readFile(join(root, 'content-client.js'))), prior.bundleHash);
  assert.equal(hash(await privateFile('localhost.crt')), prior.certificateHash);
  assert.equal(
    await lstat(join(root, 'data/postmaster.pid')).catch((e) =>
      e.code === 'ENOENT' ? null : Promise.reject(e),
    ),
    null,
  );
  const oldDir = 'docs/v2/candidates/openmaic-141';
  const oldRefBytes = await readFile(join(oldDir, 'reference-pg16.json'));
  const oldPin = JSON.parse(await readFile(join(oldDir, 'pin-pg16.json'), 'utf8'));
  assert.equal(hash(oldRefBytes), oldPin.sha256);
  assert.equal(JSON.parse(oldRefBytes.toString()).nativeFingerprint, prior.nativeFingerprint);
  await mkdir(output, { mode: 0o700 });
  await privateEntry(output, true);
  const journal = join(output, 'UPGRADING.json');
  await writeFile(
    journal,
    JSON.stringify({ status: 'UPGRADING', evidenceOrigin: 'LOCAL', sourceManifestSha256: pin }),
    { mode: 0o600, flag: 'wx' },
  );
  const target = await mkdtemp('/tmp/zhiban-trial-content-');
  const socket = join(target, 'socket'),
    data = join(target, 'data');
  const origin = process.argv.includes('--v150-shadow') ? 'https://127.0.0.1:3477' : oldOrigin;
  const pools: Pool[] = [];
  const pool = (user = 'postgres', database = business) => {
    const p = new Pool({
      host: socket,
      port: pgPort,
      user,
      database,
      max: 1,
      connectionTimeoutMillis: 3000,
      statement_timeout: 30000,
    });
    pools.push(p);
    return p;
  };
  let started = false,
    complete = false;
  try {
    for (const entry of await readdir(root)) {
      await cp(join(root, entry), join(target, entry), {
        recursive: true,
        dereference: false,
        errorOnExist: true,
        force: false,
      });
    }
    await mkdir(socket, { mode: 0o700 });
    assert.equal(await realpath(data), data);
    execFileSync(
      join(bin, 'pg_ctl'),
      [
        '-D',
        data,
        '-l',
        join(target, 'postgres.log'),
        '-o',
        `-p ${pgPort} -k ${socket} -c listen_addresses=''`,
        '-w',
        'start',
      ],
      { stdio: 'pipe' },
    );
    started = true;
    const admin = pool(),
      native = pool('zhiban_openmaic_migrator', nativeDb),
      lesson = pool('zhiban_lesson_runtime', lessonDb);
    const endpoint = (
      await admin.query(
        "SELECT current_setting('data_directory') AS path,current_setting('listen_addresses') AS tcp,current_setting('server_version_num')::int/10000 AS major",
      )
    ).rows[0];
    assert.deepEqual(endpoint, { path: data, tcp: '', major: 16 });
    assert.equal((await contentProfile(admin)).fingerprint, prior.profile);
    for (const context of businessContexts) {
      const schema = 'zhiban_' + context.replaceAll('-', '_');
      const b = await admin.connect();
      try {
        const exists = (
          await b.query('SELECT to_regclass($1) AS name', [schema + '.schema_migrations'])
        ).rows[0].name;
        const ledger = exists
          ? (await b.query(`SELECT version,checksum FROM ${schema}.schema_migrations`)).rows
          : [];
        const dir = `lib/zhiban/infrastructure/${context}/postgres/migrations`;
        for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
          const sql = await readFile(join(dir, file), 'utf8');
          const version = file.slice(0, 4);
          const applied = ledger.find((r) => r.version === version);
          if (applied) {
            assert.equal(
              applied.checksum,
              hash(sql),
              'Historical checksum ' + context + '/' + file,
            );
            continue;
          }
          await b.query('BEGIN');
          try {
            await b.query('SET LOCAL ROLE zhiban_identity_owner');
            await b.query(sql);
            await b.query(
              `INSERT INTO ${schema}.schema_migrations(version,checksum) VALUES($1,$2)`,
              [version, hash(sql)],
            );
            await b.query('COMMIT');
          } catch (error) {
            await b.query('ROLLBACK');
            throw error;
          }
        }
      } finally {
        b.release(true);
      }
    }
    const n = await native.connect();
    try {
      await n.query('SET ROLE zhiban_openmaic_owner');
      await n.query('SET search_path=pg_catalog,public,pg_temp');
      assert.equal(await catalogFingerprint(n, 'public'), prior.nativeFingerprint);
      await n.query('SET search_path=public,pg_catalog,pg_temp');
      await ensureAssetSchema(n);
      await n.query('GRANT SELECT,INSERT,DELETE ON asset_blob_stages TO zhiban_openmaic_runtime');
      await n.query('GRANT UPDATE(expires_at) ON asset_blob_stages TO zhiban_openmaic_runtime');
    } finally {
      n.release(true);
    }
    const a = await lesson.connect();
    try {
      await a.query('SET search_path=public,pg_catalog,pg_temp');
      const ledger = (
        await a.query(
          'SELECT store,version,name,checksum FROM openmaic_schema_migrations WHERE store=ANY($1::text[]) ORDER BY store,version',
          [APP_SCHEMA_STORES.map((s) => s.store)],
        )
      ).rows;
      const expected = await expectedSchemaState(APP_SCHEMA_STORES);
      assert.deepEqual(
        ledger,
        expected.filter((r) => ledger.some((p) => p.store === r.store && p.version === r.version)),
      );
      for (const set of APP_SCHEMA_STORES) await applySchemaMigrations(a, set);
    } finally {
      a.release(true);
    }
    const rebind = (json: string) =>
      json.replaceAll(snapshot.originalRoot, target).replaceAll(oldOrigin, origin);
    for (const name of ['content-installation.json', 'member-control.json', 'accounts.json'])
      await writeFile(join(target, name), rebind(await readFile(join(target, name), 'utf8')), {
        mode: 0o600,
      });
    const installation = await issueUpgradedContent150({
      owned: target,
      socket,
      pool,
      certificateHash: prior.certificateHash,
      snapshotManifestSha256: pin,
      originalReceiptSha256: hash(priorBytes),
    });
    for (const p of pools.splice(0)) await p.end();
    execFileSync(join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'pipe' });
    started = false;
    const meta = JSON.parse(rebind(JSON.stringify(snapshot.metadata)));
    const next = await saveSnapshot(target, false, {
      ...meta,
      origin,
      contentInstallation: installation,
    });
    // restoreLatest requires an absent working root. Keep the closed working copy on failure.
    await rm(target, { recursive: true });
    await unlink(journal);
    complete = true;
    console.log(
      JSON.stringify({ status: 'READY', origin, evidenceOrigin: 'LOCAL', snapshot: next }),
    );
  } finally {
    for (const p of pools) await p.end().catch(() => {});
    if (started)
      execFileSync(join(bin, 'pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], {
        stdio: 'pipe',
      });
    if (!complete)
      await writeFile(join(output, 'FAILED.json'), JSON.stringify({ status: 'FAILED', target }), {
        mode: 0o600,
      });
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'PG16 copy upgrade rejected');
  process.exitCode = 1;
});
