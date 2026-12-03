/** Explicit LOCAL v1.4.1 → v1.5.0 upgrade, checked against an independent source profile. */
import assert from 'node:assert/strict';
import { version as sourceVersion } from '@/package.json';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFile, lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import { v7 } from 'uuid';
import { applySchemaMigrations } from '@openmaic/storage/pg-migrations';
import { authoringStores } from '@/lib/zhiban/infrastructure/production/authoring-schema';
import { expectedSchemaState } from '@/lib/zhiban/infrastructure/openmaic/schema-state';
import {
  official150 as official,
  official141,
  catalogFingerprint,
} from '@/lib/zhiban/infrastructure/openmaic/catalog';
import {
  databaseProfile,
  businessLedger,
  type SourceProfile,
} from '@/lib/zhiban/infrastructure/production/profile';
import {
  loadRuntime,
  runtimePools,
  verifyDatabaseSet,
  deploymentLock,
  type RuntimeInput,
  type ReadyReceipt,
} from '@/lib/zhiban/infrastructure/production/deployment';
import {
  digest,
  privateBytes,
  privateJson,
  saveJson,
} from '@/lib/zhiban/infrastructure/production/files';

interface Input {
  kind: 'LOCAL_OPENMAIC_150_UPGRADE_V1';
  root: string;
  socket: string;
  port: number;
  oldRuntimeFile: string;
  runtimeFile: string;
  issuerFile: string;
  backupManifest: string;
}

async function main() {
  assert.equal(sourceVersion, '1.5.0', 'Use the historical v1.5.0 source for this upgrade');
  assert.equal(process.argv.length, 3);
  const input = await privateJson<Input>(process.argv[2]);
  assert.equal(input.kind, 'LOCAL_OPENMAIC_150_UPGRADE_V1');
  for (const path of [input.root, join(input.root, 'data'), input.socket]) {
    const st = await lstat(path);
    assert.ok(st.isDirectory() && st.uid === process.getuid?.() && !(st.mode & 0o077));
    assert.equal(await realpath(path), path);
  }
  const backupPin = digest(await privateBytes(input.backupManifest));
  const old = await privateJson<RuntimeInput>(input.oldRuntimeFile);
  const oldRaw = await privateBytes(input.oldRuntimeFile);
  const prior = await privateJson<{ body: ReadyReceipt; signature: string }>(
    join(old.stateDirectory, 'RECEIPT.json'),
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
  assert.equal(prior.body.status, 'READY');
  assert.equal(prior.body.instanceId, old.instanceId);
  assert.equal(prior.body.profilePin, old.profilePin);
  const oldJournal = await privateJson<{ instanceId: string; status: string; binding: string }>(
    join(old.stateDirectory, 'INSTALLATION.json'),
  );
  assert.equal(oldJournal.instanceId, old.instanceId);
  assert.equal(oldJournal.status, 'READY');
  assert.equal(oldJournal.binding, prior.body.runtimeBinding);
  const oldHashes: Record<string, string> = {};
  for (const path of [
    old.tls.certificateFile,
    old.tls.privateKeyFile,
    ...(old.trustedProxy ? [old.trustedProxy.tokenFile] : []),
    ...Object.values(old.connections).flatMap((connection) => [
      connection.credentialFile,
      ...(connection.caFile ? [connection.caFile] : []),
    ]),
    ...(old.serviceEnvironment
      ? [old.serviceEnvironment.file, ...Object.keys(old.serviceEnvironment.files)]
      : []),
  ])
    oldHashes[path] = digest(await privateBytes(path));
  assert.equal(
    digest(JSON.stringify({ raw: digest(oldRaw), hashes: oldHashes })),
    prior.body.runtimeBinding,
    'Prior runtime private closure rejected',
  );
  const oldProfileBytes = await privateBytes(old.profileFile);
  assert.equal(digest(oldProfileBytes), old.profilePin);
  const previous = JSON.parse(oldProfileBytes.toString()) as SourceProfile;
  assert.equal(previous.kind, 'ZHIBAN_OPENMAIC_141_SOURCE_PROFILE_V1');
  assert.deepEqual(previous.provider, official141);

  const x = await loadRuntime(input.runtimeFile);
  const c = x.config;
  assert.deepEqual(c.databases, old.databases);
  assert.deepEqual(x.profile.provider, official);
  assert.equal(c.address, '127.0.0.1');
  for (const connection of Object.values(c.connections)) {
    assert.equal(connection.host, '127.0.0.1');
    assert.equal(connection.port, input.port);
  }
  const issuer = createPrivateKey(await privateBytes(input.issuerFile));
  assert.equal(issuer.asymmetricKeyType, 'ed25519');
  assert.equal(
    digest(createPublicKey(issuer).export({ type: 'spki', format: 'der' })),
    c.receiptAuthority.spkiSha256,
  );
  const clients: Client[] = [];
  const pools = await runtimePools(c);
  const journal = join(c.stateDirectory, 'INSTALLATION.json');
  const state = {
    kind: 'ZHIBAN_INSTALLATION_JOURNAL_V1',
    instanceId: c.instanceId,
    binding: x.binding,
  };
  let changing = false;
  try {
    for (const database of [c.databases.business, c.databases.content, c.databases.authoring]) {
      const q = new Client({
        host: input.socket,
        port: input.port,
        database,
        user: 'postgres',
        connectionTimeoutMillis: 3000,
        statement_timeout: 30000,
        lock_timeout: 5000,
      });
      await q.connect();
      clients.push(q);
      const identity = (
        await q.query(
          "SELECT current_setting('data_directory') AS path,current_setting('listen_addresses') AS listen,current_setting('server_version_num')::int/10000 AS major",
        )
      ).rows[0];
      assert.deepEqual(identity, {
        path: join(input.root, 'data'),
        listen: '127.0.0.1',
        major: 18,
      });
      await q.query('SET search_path=public,pg_catalog,pg_temp');
    }
    const [business, native, authoring] = clients;
    assert.equal(
      (await business.query('SELECT pg_try_advisory_lock($1) AS ok', [deploymentLock])).rows[0].ok,
      true,
    );
    const active = (
      await business.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name='zhiban-production-host' AND pid<>pg_backend_pid()",
      )
    ).rows;
    assert.equal(active.length, 0, 'Stop the source host before upgrading');
    for (const [key, pool] of [
      ['business', pools.control],
      ['content', pools.native],
      ['authoring', pools.authoring],
    ] as const)
      assert.equal(
        await databaseProfile(pool),
        previous.installed[key],
        'Prior ' + key + ' profile rejected',
      );
    assert.equal(await businessLedger(pools.control), previous.businessLedger);
    const deployment = (
      await business.query(
        "SELECT official_sha AS sha,storage_version AS storage,dsl_version AS dsl,renderer_version AS renderer FROM zhiban_bridge.deployment_registry WHERE deployment_id=$1 AND state='VERIFIED'",
        [prior.body.deploymentId],
      )
    ).rows;
    assert.deepEqual(deployment, [official141]);
    const sets = await authoringStores();
    const expected = await expectedSchemaState(sets);
    const ledger = (
      await authoring.query(
        'SELECT store,version,name,checksum FROM public.openmaic_schema_migrations ORDER BY store,version',
      )
    ).rows;
    assert.deepEqual(ledger, previous.authoring.ledger);
    assert.deepEqual(
      ledger,
      expected.filter((row) =>
        ledger.some((oldRow) => oldRow.store === row.store && oldRow.version === row.version),
      ),
      'Historical migration checksums rejected',
    );
    await saveJson(journal, {
      ...state,
      status: 'INSTALLING',
      phase: 'OPENMAIC_150_UPGRADE',
      backupPin,
    });
    changing = true;
    await authoring.query('SET ROLE zhiban_authoring_owner');
    for (const set of sets) await applySchemaMigrations(authoring, set);
    await authoring.query('RESET ROLE');
    const sql = await readFile(
      'lib/zhiban/infrastructure/identity/postgres/migrations/0017_openmaic_150_versions.sql',
      'utf8',
    );
    const deploymentId = v7();
    await business.query('BEGIN');
    try {
      await business.query('SET LOCAL ROLE zhiban_identity_owner');
      await business.query(sql);
      await business.query(
        "INSERT INTO zhiban_identity.schema_migrations(version,checksum) VALUES('0017',$1)",
        [digest(sql)],
      );
      await business.query(
        'INSERT INTO zhiban_bridge.deployment_registry VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$9)',
        [
          deploymentId,
          'LOCAL_OFFLINE_OPENMAIC_150',
          official.sha,
          official.storage,
          official.dsl,
          official.renderer,
          await catalogFingerprint(native, 'public'),
          'VERIFIED',
          Date.now(),
        ],
      );
      await business.query('COMMIT');
    } catch (error) {
      await business.query('ROLLBACK');
      throw error;
    }
    await verifyDatabaseSet(c, x.profile, pools, 'installed');
    const body: ReadyReceipt & { evidenceOrigin: 'LOCAL'; githubActions: false } = {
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
      evidenceOrigin: 'LOCAL',
      githubActions: false,
    };
    const signature = sign(null, Buffer.from(JSON.stringify(body)), issuer).toString('base64');
    await saveJson(join(c.stateDirectory, 'RECEIPT.json'), { body, signature });
    await saveJson(journal, { ...state, status: 'READY', phase: 'READY', backupPin });
    console.log(
      JSON.stringify({
        status: 'READY',
        evidenceOrigin: 'LOCAL',
        githubActions: false,
        profilePin: c.profilePin,
        backupPin,
        deploymentId,
      }),
    );
  } catch (error) {
    if (changing)
      await saveJson(journal, {
        ...state,
        status: 'FAILED',
        phase: 'OPENMAIC_150_UPGRADE',
        backupPin,
      });
    throw error;
  } finally {
    await Promise.all([
      ...clients.map((q) => q.end()),
      ...Object.values(pools).map((p) => p.end()),
    ]);
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'LOCAL v1.5.0 upgrade rejected');
  process.exitCode = 1;
});
