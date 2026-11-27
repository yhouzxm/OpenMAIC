/** Offline rehearsal of the upstream asset migrations against owned, socket-only trial copies. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import { ASSET_PG_MIGRATIONS, ensureAssetSchema } from '@openmaic/storage/asset/pg';
import { DOCUMENT_PG_MIGRATIONS } from '@openmaic/storage/document/pg';
import { expectedSchemaState } from '@/lib/zhiban/infrastructure/openmaic/schema-state';
import { catalogFingerprint } from '@/lib/zhiban/infrastructure/openmaic/catalog';
import { version as sourceVersion } from '@/package.json';
import { version as storageVersion } from '@/packages/@openmaic/storage/package.json';

const targets = {
  16: [
    ['zhiban_trial_content_disposable'],
    ['zhiban_trial_content_native', 'zhiban_openmaic_owner', 'zhiban_openmaic_runtime'],
    ['zhiban_trial_lesson_native', 'zhiban_lesson_runtime', 'zhiban_lesson_runtime'],
  ],
  18: [
    ['zhiban_fresh_business'],
    ['zhiban_fresh_content', 'zhiban_openmaic_owner', 'zhiban_openmaic_runtime'],
    ['zhiban_fresh_authoring', 'zhiban_authoring_owner', 'zhiban_authoring_runtime'],
  ],
} as const;

const quote = (id: string) => '"' + id.replaceAll('"', '""') + '"';

async function verifyAssetWrite(client: Client, role: string) {
  const id = randomUUID();
  const bytes = Buffer.from(id, 'utf8');
  const hash = createHash('sha256').update(bytes).digest('hex');
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL ROLE ${quote(role)}`);
    await client.query('INSERT INTO asset_blobs(content_hash,byte_size,bytes) VALUES($1,$2,$3)', [
      hash,
      bytes.length,
      bytes,
    ]);
    await client.query("INSERT INTO asset_blob_stages VALUES($1,$2,now()+interval '1 minute')", [
      id,
      hash,
    ]);
    assert.equal(
      (
        await client.query(
          "UPDATE asset_blob_stages SET expires_at=now()+interval '2 minutes' WHERE id=$1",
          [id],
        )
      ).rowCount,
      1,
    );
    assert.equal(
      (await client.query('DELETE FROM asset_blob_stages WHERE id=$1', [id])).rowCount,
      1,
    );
    await client.query(
      `INSERT INTO asset_entries(id,principal,content_hash,mime,meta,created_at)
       VALUES($1,'local-rehearsal',$2,'application/octet-stream','{}',0)`,
      [id, hash],
    );
    await client.query("INSERT INTO document_asset_refs VALUES($1,'retained','',$1)", [id]);
    assert.deepEqual(
      (
        await client.query(
          `SELECT b.bytes FROM document_asset_refs r JOIN asset_entries e ON e.id=r.asset_id
         JOIN asset_blobs b ON b.content_hash=e.content_hash WHERE r.stage_id=$1 AND r.scope='retained'`,
          [id],
        )
      ).rows,
      [{ bytes }],
    );
  } finally {
    await client.query('ROLLBACK');
  }
}

async function dataFacts(client: Client) {
  // Include business/authorization ledgers. Only the upstream asset ledger and
  // newly installed, empty stage-pin table are allowed to change.
  const tables = await client.query<{ schema: string; name: string }>(
    `SELECT schemaname AS schema,tablename AS name FROM pg_tables
      WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema'
      ORDER BY 1,2`,
  );
  const facts: Record<string, { rows: number; sha256: string }> = {};
  for (const { schema, name } of tables.rows) {
    if (schema === 'public' && name === 'asset_blob_stages') continue;
    const where =
      schema === 'public' && name === 'openmaic_schema_migrations' ? " WHERE store <> 'asset'" : '';
    const result = await client.query<{ row: string }>(
      `SELECT md5(to_jsonb(t)::text) AS row FROM ${quote(schema)}.${quote(name)} t${where} ORDER BY 1`,
    );
    const hash = createHash('sha256');
    for (const { row } of result.rows) hash.update(row + '\n');
    facts[`${schema}.${name}`] = { rows: result.rowCount ?? 0, sha256: hash.digest('hex') };
  }
  return facts;
}

async function migrate(root: string, major: 16 | 18, action: 'migrate' | 'verify') {
  const port = 56740 + major;
  const expected = await expectedSchemaState([ASSET_PG_MIGRATIONS, DOCUMENT_PG_MIGRATIONS]);
  const source = expected.filter((entry) => entry.store !== 'asset' || entry.version <= 2);
  const report = [];
  for (const [database, owner, runtime] of targets[major]) {
    const client = new Client({
      host: join(root, 'socket'),
      port,
      database,
      user: 'postgres',
      connectionTimeoutMillis: 3000,
      statement_timeout: 30000,
      lock_timeout: 5000,
      application_name: 'zhiban-local-openmaic-141-rehearsal',
    });
    await client.connect();
    try {
      const identity = (
        await client.query(`SELECT current_database() AS db, session_user,
          current_setting('data_directory') AS data,
          current_setting('listen_addresses') AS listen,
          current_setting('server_version_num')::int / 10000 AS major,
          NOT EXISTS (SELECT 1 FROM pg_stat_activity
            WHERE backend_type='client backend' AND pid<>pg_backend_pid()) AS exclusive`)
      ).rows[0];
      assert.deepEqual(identity, {
        db: database,
        session_user: 'postgres',
        data: join(root, 'data'),
        listen: '',
        major,
        exclusive: true,
      });
      assert.equal(
        (await client.query('SELECT pg_try_advisory_lock(12061017) AS ok')).rows[0].ok,
        true,
      );
      await client.query("SET timezone='UTC'");
      await client.query('SET search_path=public,pg_catalog,pg_temp');
      const facts = await dataFacts(client);
      const before = await catalogFingerprint(client, 'public');
      if (owner) {
        assert.ok(runtime);
        const ledger = async () =>
          (
            await client.query(
              `SELECT store,version,name,checksum FROM public.openmaic_schema_migrations
                WHERE store IN ('asset','document') ORDER BY store,version`,
            )
          ).rows;
        assert.deepEqual(await ledger(), action === 'migrate' ? source : expected);
        const owners = (
          await client.query(
            `SELECT DISTINCT pg_get_userbyid(relowner) AS owner FROM pg_class
              WHERE oid IN ('public.document_asset_refs'::regclass,
                'public.asset_blobs'::regclass,'public.openmaic_schema_migrations'::regclass)`,
          )
        ).rows;
        assert.deepEqual(owners, [{ owner }]);
        if (action === 'migrate') {
          await client.query(`SET ROLE ${quote(owner)}`);
          await ensureAssetSchema(client);
          if (runtime !== owner) {
            await client.query(
              `GRANT SELECT, INSERT, DELETE ON public.asset_blob_stages TO ${quote(runtime)}`,
            );
            await client.query(
              `GRANT UPDATE(expires_at) ON public.asset_blob_stages TO ${quote(runtime)}`,
            );
          }
          await client.query('RESET ROLE');
        }
        assert.deepEqual(await ledger(), expected);
        const acl = (
          await client.query(
            `SELECT
              has_table_privilege($1,'public.asset_blob_stages','SELECT') AS read,
              has_table_privilege($1,'public.asset_blob_stages','INSERT') AS insert,
              has_table_privilege($1,'public.asset_blob_stages','DELETE') AS delete,
              has_column_privilege($1,'public.asset_blob_stages','expires_at','UPDATE') AS renew,
              has_column_privilege($1,'public.asset_blob_stages','content_hash','UPDATE') AS rebind,
              EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL
                aclexplode(COALESCE(c.relacl, acldefault('r',c.relowner))) a
                WHERE c.oid='public.asset_blob_stages'::regclass AND a.grantee=0) AS public
            `,
            [runtime],
          )
        ).rows[0];
        assert.deepEqual(acl, {
          read: true,
          insert: true,
          delete: true,
          renew: true,
          rebind: runtime === owner,
          public: false,
        });
        assert.equal(
          (await client.query('SELECT 1 FROM public.asset_blob_stages LIMIT 1')).rowCount,
          0,
        );
        if (action === 'verify') await verifyAssetWrite(client, runtime);
      }
      assert.deepEqual(
        await dataFacts(client),
        facts,
        'Pre-existing data changed during migration',
      );
      const after = await catalogFingerprint(client, 'public');
      if (!owner || action === 'verify') assert.equal(after, before);
      report.push({
        database,
        before,
        after,
        tables: Object.keys(facts).length,
        assetVersion: owner ? 4 : null,
        data: facts,
      });
    } finally {
      await client.end();
    }
  }
  console.log(
    JSON.stringify(
      { evidenceOrigin: 'LOCAL', githubActions: false, major, action, report },
      null,
      2,
    ),
  );
}

async function main() {
  assert.equal(sourceVersion, '1.4.1');
  assert.equal(storageVersion, '0.39.3');
  assert.equal(ASSET_PG_MIGRATIONS.migrations.at(-1)?.version, 4);
  const [root, selected, action, extra] = process.argv.slice(2);
  assert.ok(selected === '16' || selected === '18');
  assert.ok(action === 'migrate' || action === 'verify');
  assert.equal(extra, undefined);
  assert.match(root, new RegExp('^/tmp/zhiban-141-rehearsal-[A-Za-z0-9]+/pg' + selected + '$'));
  for (const path of [root, join(root, 'socket'), join(root, 'data')]) {
    const info = await lstat(path);
    assert.ok(info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & 0o077));
    assert.equal(await realpath(path), path);
  }
  await migrate(root, selected === '16' ? 16 : 18, action);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Isolated migration failed');
  process.exitCode = 1;
});
