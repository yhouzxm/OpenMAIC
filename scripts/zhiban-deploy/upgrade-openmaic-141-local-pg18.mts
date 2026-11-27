/** LOCAL rehearsal only. Rebinds a restored, isolated PG18 database set after exact catalog checks. */
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { Client, type Pool } from 'pg';
import { v7 } from 'uuid';
import { ensureAssetSchema } from '@openmaic/storage/asset/pg';
import { applySchemaMigrations } from '@openmaic/storage/pg-migrations';
import { expectedSchemaState } from '@/lib/zhiban/infrastructure/openmaic/schema-state';
import {
  catalogFingerprint,
  official,
  official130,
} from '@/lib/zhiban/infrastructure/openmaic/catalog';
import { authoringStores } from '@/lib/zhiban/infrastructure/production/authoring-schema';
import {
  deploymentLock,
  loadRuntime,
  runtimePools,
  verifyDatabaseSet,
  type ReadyReceipt,
  type RuntimeInput,
} from '@/lib/zhiban/infrastructure/production/deployment';
import {
  databaseProfile,
  businessLedger,
  type SourceProfile,
} from '@/lib/zhiban/infrastructure/production/profile';
import {
  digest,
  privateBytes,
  privateJson,
  saveJson,
} from '@/lib/zhiban/infrastructure/production/files';

const ledgerSql =
  'SELECT store,version,name,checksum FROM public.openmaic_schema_migrations ORDER BY store,version';
const pendingMigration =
  'lib/zhiban/infrastructure/identity/postgres/migrations/0016_openmaic_141_versions.sql';

async function main() {
  const [root, oldRuntimeFile, backupManifest] = process.argv.slice(2);
  assert.equal(process.argv.length, 5);
  const shadow = /^\/tmp\/zhiban-141-host-clone-[A-Za-z0-9]+$/.test(root);
  const local =
    dirname(root) === join(homedir(), '.local/state') &&
    /\/zhiban-141-lan-[A-Za-z0-9]+$/.test(root);
  assert.ok(shadow || local, 'Explicit private LOCAL upgrade root required');
  const port = shadow ? 56772 : 56773;
  for (const dir of [root, join(root, 'socket'), join(root, 'data'), join(root, 'instance')]) {
    const st = await lstat(dir);
    assert.ok(st.isDirectory() && st.uid === process.getuid?.() && !(st.mode & 0o077));
    assert.equal(await realpath(dir), dir);
  }
  const old = await privateJson<RuntimeInput>(oldRuntimeFile);
  const prior = await privateJson<{ body: ReadyReceipt; signature: string }>(
    join(old.stateDirectory, 'RECEIPT.json'),
  );
  const oldJournal = await privateJson<{ status: string; binding: string; instanceId: string }>(
    join(old.stateDirectory, 'INSTALLATION.json'),
  );
  const priorKey = createPublicKey(old.receiptAuthority.publicKey);
  assert.equal(priorKey.asymmetricKeyType, 'ed25519');
  assert.equal(
    digest(priorKey.export({ type: 'spki', format: 'der' })),
    old.receiptAuthority.spkiSha256,
  );
  assert.ok(
    verify(
      null,
      Buffer.from(JSON.stringify(prior.body)),
      priorKey,
      Buffer.from(prior.signature, 'base64'),
    ),
  );
  assert.equal(prior.body.kind, 'ZHIBAN_INSTALLATION_RECEIPT_V1');
  assert.equal(prior.body.instanceId, old.instanceId);
  assert.equal(prior.body.profilePin, old.profilePin);
  assert.equal(prior.body.status, 'READY');
  assert.equal(oldJournal.instanceId, old.instanceId);
  assert.equal(oldJournal.status, 'READY');
  assert.equal(oldJournal.binding, prior.body.runtimeBinding);
  const oldProfileBytes = await privateBytes(old.profileFile);
  assert.equal(digest(oldProfileBytes), old.profilePin);
  const previous = JSON.parse(oldProfileBytes.toString()) as SourceProfile;
  assert.deepEqual(previous.provider, official130);

  const x = await loadRuntime(join(root, 'runtime.json'));
  const c = x.config;
  assert.equal(c.address, '127.0.0.1');
  assert.equal(c.port, shadow ? 3493 : 3495);
  assert.equal(c.stateDirectory, join(root, 'instance'));
  assert.equal(c.origin, old.origin);
  assert.deepEqual(c.identity, old.identity);
  assert.deepEqual(c.databases, old.databases);
  assert.notEqual(c.instanceId, old.instanceId);
  for (const connection of Object.values(c.connections)) {
    assert.equal(connection.host, '127.0.0.1');
    assert.equal(connection.port, port);
    assert.equal(connection.credentialFile, join(root, connection.role + '.env'));
  }
  const issuer = createPrivateKey(await privateBytes(join(root, 'issuer.pem')));
  assert.equal(issuer.asymmetricKeyType, 'ed25519');
  assert.equal(
    digest(createPublicKey(issuer).export({ type: 'spki', format: 'der' })),
    c.receiptAuthority.spkiSha256,
  );
  const backupPin = digest(await privateBytes(backupManifest));
  const open = async (database: string) => {
    const q = new Client({
      host: join(root, 'socket'),
      port,
      database,
      user: 'postgres',
      connectionTimeoutMillis: 3000,
      statement_timeout: 30000,
      lock_timeout: 5000,
    });
    await q.connect();
    const identity = (
      await q.query(`SELECT current_setting('data_directory') AS path,
      current_setting('listen_addresses') AS listen, current_setting('server_version_num')::int/10000 AS major`)
    ).rows[0];
    assert.deepEqual(identity, { path: join(root, 'data'), listen: '127.0.0.1', major: 18 });
    await q.query('SET search_path=public,pg_catalog,pg_temp');
    return q;
  };
  const clients: Client[] = [];
  const pools = await runtimePools(c);
  try {
    for (const key of ['business', 'content', 'authoring'] as const)
      clients.push(await open(c.databases[key]));
    const [business, native, authoring] = clients;
    assert.equal(
      (await business.query('SELECT pg_try_advisory_lock($1) AS ok', [deploymentLock])).rows[0].ok,
      true,
    );
    for (const [key, pool] of [
      ['business', pools.control],
      ['content', pools.native],
      ['authoring', pools.authoring],
    ] as [keyof RuntimeInput['databases'], Pool][])
      assert.equal(
        await databaseProfile(pool),
        previous.installed[key],
        'Previous ' + key + ' catalog mismatch',
      );
    assert.equal(await businessLedger(pools.control), previous.businessLedger);
    assert.deepEqual((await authoring.query(ledgerSql)).rows, previous.authoring.ledger);
    const oldDeployment = (
      await business.query(
        `SELECT official_sha AS sha,storage_version AS storage,dsl_version AS dsl,renderer_version AS renderer
       FROM zhiban_bridge.deployment_registry WHERE deployment_id=$1 AND state='VERIFIED'`,
        [prior.body.deploymentId],
      )
    ).rows;
    assert.deepEqual(oldDeployment, [official130]);
    const oldNative = (await native.query(ledgerSql)).rows;
    assert.deepEqual(
      oldNative,
      (await expectedSchemaState()).filter((r) => r.store !== 'asset' || r.version <= 2),
    );

    const journal = join(c.stateDirectory, 'INSTALLATION.json');
    const receiptPath = join(c.stateDirectory, 'RECEIPT.json');
    assert.equal(
      await lstat(receiptPath).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e))),
      null,
    );
    const state = {
      kind: 'ZHIBAN_INSTALLATION_JOURNAL_V1',
      instanceId: c.instanceId,
      binding: x.binding,
    };
    await saveJson(journal, { ...state, status: 'INSTALLING', phase: 'LOCAL_COPY_UPGRADE' }, true);
    try {
      await native.query('SET ROLE zhiban_openmaic_owner');
      await ensureAssetSchema(native);
      await native.query(
        'GRANT SELECT,INSERT,DELETE ON asset_blob_stages TO zhiban_openmaic_runtime',
      );
      await native.query(
        'GRANT UPDATE(expires_at) ON asset_blob_stages TO zhiban_openmaic_runtime',
      );
      await native.query('RESET ROLE');
      await native.query('SET search_path=pg_catalog,public,pg_temp');
      const fp = await catalogFingerprint(native, 'public');

      const sets = await authoringStores();
      const expected = await expectedSchemaState(sets);
      const priorLedger = (await authoring.query(ledgerSql)).rows;
      assert.deepEqual(
        priorLedger,
        expected.filter((r) =>
          priorLedger.some((p) => p.store === r.store && p.version === r.version),
        ),
      );
      const tableNames = async () =>
        (
          await authoring.query<{ tablename: string }>(
            "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
          )
        ).rows.map((row) => row.tablename);
      const before = new Set(await tableNames());
      await authoring.query('SET ROLE zhiban_authoring_owner');
      for (const set of sets) await applySchemaMigrations(authoring, set);
      for (const table of (await tableNames()).filter((table) => !before.has(table))) {
        assert.match(table, /^[a-z_][a-z_0-9]+$/);
        await authoring.query(
          `GRANT SELECT,INSERT,UPDATE,DELETE ON public.${table} TO zhiban_authoring_runtime`,
        );
      }
      await authoring.query('REVOKE UPDATE ON asset_blob_stages FROM zhiban_authoring_runtime');
      await authoring.query(
        'GRANT UPDATE(expires_at) ON asset_blob_stages TO zhiban_authoring_runtime',
      );
      await authoring.query(
        'GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO zhiban_authoring_runtime',
      );
      await authoring.query('RESET ROLE');

      const sql = await readFile(pendingMigration, 'utf8');
      const deploymentId = v7();
      await business.query('BEGIN');
      try {
        await business.query('SET LOCAL ROLE zhiban_identity_owner');
        await business.query(sql);
        await business.query(
          "INSERT INTO zhiban_identity.schema_migrations(version,checksum) VALUES('0016',$1)",
          [digest(sql)],
        );
        await business.query(
          'INSERT INTO zhiban_bridge.deployment_registry VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$9)',
          [
            deploymentId,
            'LOCAL_OFFLINE_OPENMAIC_141',
            official.sha,
            official.storage,
            official.dsl,
            official.renderer,
            fp,
            'VERIFIED',
            Date.now(),
          ],
        );
        await business.query('COMMIT');
      } catch (e) {
        await business.query('ROLLBACK');
        throw e;
      }
      await verifyDatabaseSet(c, x.profile, pools, 'installed');
      const body: ReadyReceipt = {
        kind: 'ZHIBAN_INSTALLATION_RECEIPT_V1',
        instanceId: c.instanceId,
        status: 'READY',
        profilePin: c.profilePin,
        runtimeBinding: x.binding,
        deploymentId,
        firstAdministrator: prior.body.firstAdministrator,
        issuedAt: new Date().toISOString(),
        restoredFrom: {
          backupPin,
          instanceId: old.instanceId,
          deploymentId: prior.body.deploymentId,
        },
      };
      await saveJson(
        receiptPath,
        {
          body,
          signature: sign(null, Buffer.from(JSON.stringify(body)), issuer).toString('base64'),
        },
        true,
      );
      await saveJson(journal, { ...state, status: 'READY', phase: 'READY' });
      console.log(
        JSON.stringify({ status: 'READY', evidenceOrigin: 'LOCAL', profilePin: c.profilePin }),
      );
    } catch (error) {
      await saveJson(journal, { ...state, status: 'FAILED', phase: 'LOCAL_COPY_UPGRADE' });
      throw error;
    }
  } finally {
    await Promise.all([
      ...clients.map((client) => client.end()),
      ...Object.values(pools).map((pool) => pool.end()),
    ]);
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Local PG18 copy upgrade refused');
  process.exitCode = 1;
});
