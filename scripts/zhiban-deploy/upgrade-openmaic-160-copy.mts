/** Explicit LOCAL v1.5.0 → v1.6.0 upgrade, checked against an independent source profile. */
import assert from 'node:assert/strict';
import { version as sourceVersion } from '@/package.json';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFile, lstat, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Client } from 'pg';
import { v7 } from 'uuid';
import { applySchemaMigrations } from '@openmaic/storage/pg-migrations';
import { authoringStores } from '@/lib/zhiban/infrastructure/production/authoring-schema';
import {
  documentSchemaSets,
  expectedSchemaState,
  verifyNativeSchemaState,
} from '@/lib/zhiban/infrastructure/openmaic/schema-state';
import {
  official160 as official,
  official150,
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
  kind: 'LOCAL_OPENMAIC_160_UPGRADE_V1';
  root: string;
  socket: string;
  port: number;
  oldRuntimeFile: string;
  runtimeFile: string;
  issuerFile: string;
  backupManifest: string;
}

async function main() {
  assert.equal(sourceVersion, '1.6.0');
  assert.equal(process.argv.length, 3);
  const input = await privateJson<Input>(process.argv[2]);
  assert.equal(input.kind, 'LOCAL_OPENMAIC_160_UPGRADE_V1');
  for (const path of [input.root, join(input.root, 'data'), input.socket]) {
    const st = await lstat(path);
    assert.ok(st.isDirectory() && st.uid === process.getuid?.() && !(st.mode & 0o077));
    assert.equal(await realpath(path), path);
  }
  const backupBytes = await privateBytes(input.backupManifest);
  const backupPin = digest(backupBytes);
  const backup = JSON.parse(backupBytes.toString()) as {
    kind: string;
    sourceRuntimeSha256: string;
    sourceReceiptSha256: string;
    sourceJournalSha256: string;
    systemIdentifier: string;
  };
  assert.equal(backup.kind, 'LOCAL_OPENMAIC_160_STOPPED_BACKUP_V1');
  assert.match(backup.systemIdentifier, /^\d+$/);
  const oldRaw = await privateBytes(input.oldRuntimeFile);
  assert.equal(digest(oldRaw), backup.sourceRuntimeSha256);
  const old = JSON.parse(oldRaw.toString()) as RuntimeInput;
  const snapshotDir = dirname(input.backupManifest);
  const priorBytes = await privateBytes(join(snapshotDir, 'RECEIPT.json'));
  assert.equal(digest(priorBytes), backup.sourceReceiptSha256);
  const prior = JSON.parse(priorBytes.toString()) as { body: ReadyReceipt; signature: string };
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
  const journalBytes = await privateBytes(join(snapshotDir, 'INSTALLATION.json'));
  assert.equal(digest(journalBytes), backup.sourceJournalSha256);
  const oldJournal = JSON.parse(journalBytes.toString()) as {
    instanceId: string;
    status: string;
    binding: string;
  };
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
  assert.equal(previous.kind, 'ZHIBAN_OPENMAIC_150_SOURCE_PROFILE_V1');
  assert.deepEqual(previous.provider, official150);

  const x = await loadRuntime(input.runtimeFile);
  const c = x.config;
  assert.deepEqual(c.databases, old.databases);
  assert.equal(c.instanceId, old.instanceId);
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
      (await business.query('SELECT system_identifier::text FROM pg_control_system()')).rows[0]
        .system_identifier,
      backup.systemIdentifier,
      'Restored cluster lineage rejected',
    );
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
    assert.deepEqual(deployment, [official150]);
    const nativeLedger = (
      await native.query(
        'SELECT store,version,name,checksum FROM public.openmaic_schema_migrations ORDER BY store,version',
      )
    ).rows;
    assert.deepEqual(
      nativeLedger,
      (await expectedSchemaState()).filter(
        ({ store, version }) => store !== 'asset' || version < 5,
      ),
      'Prior content migration checksums rejected',
    );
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
      phase: 'OPENMAIC_160_UPGRADE',
      backupPin,
    });
    changing = true;
    await native.query('SET ROLE zhiban_openmaic_owner');
    for (const set of documentSchemaSets) await applySchemaMigrations(native, set);
    await native.query(
      'REVOKE ALL ON public.asset_prefixed_bytes FROM PUBLIC,zhiban_openmaic_runtime',
    );
    await verifyNativeSchemaState(native);
    await native.query('RESET ROLE');
    await authoring.query('SET ROLE zhiban_authoring_owner');
    for (const set of sets) await applySchemaMigrations(authoring, set);
    // Match the grants of an independent v1.6.0 installation only for new tables.
    await authoring.query(
      'GRANT SELECT,INSERT,UPDATE,DELETE ON public.asset_prefixed_bytes,public.render_jobs,public.chatgpt_plan_connection,public.chatgpt_plan_sign_ins TO zhiban_authoring_runtime',
    );
    await authoring.query('RESET ROLE');
    const sql = await readFile(
      'lib/zhiban/infrastructure/identity/postgres/migrations/0018_openmaic_160_versions.sql',
      'utf8',
    );
    const deploymentId = v7();
    await business.query('BEGIN');
    try {
      await business.query('SET LOCAL ROLE zhiban_identity_owner');
      await business.query(sql);
      await business.query(
        "INSERT INTO zhiban_identity.schema_migrations(version,checksum) VALUES('0018',$1)",
        [digest(sql)],
      );
      await business.query(
        'INSERT INTO zhiban_bridge.deployment_registry VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$9)',
        [
          deploymentId,
          'LOCAL_OFFLINE_OPENMAIC_160',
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
        phase: 'OPENMAIC_160_UPGRADE',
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
  console.error(error instanceof Error ? error.message : 'LOCAL v1.6.0 upgrade rejected');
  process.exitCode = 1;
});
