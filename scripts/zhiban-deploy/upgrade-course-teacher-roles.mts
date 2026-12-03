/** Explicit same-provider LOCAL upgrade; independently pinned schema, verified backup and issuer required. */
import assert from 'node:assert/strict';
import { open, readFile, lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { constants } from 'node:fs';
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { Client } from 'pg';
import { installationLedgerDefinition } from '@/lib/zhiban/infrastructure/production/business-schema';
import {
  loadRuntime,
  runtimePools,
  verifyDatabaseSet,
  deploymentLock,
  type RuntimeInput,
  type ReadyReceipt,
} from '@/lib/zhiban/infrastructure/production/deployment';
import { businessLedger, type SourceProfile } from '@/lib/zhiban/infrastructure/production/profile';
import { teacherRelationshipPublicProfile } from '@/lib/zhiban/infrastructure/teaching/postgres/relationships';
import {
  digest,
  privateBytes,
  privateJson,
  saveJson,
} from '@/lib/zhiban/infrastructure/production/files';
interface Input {
  kind: 'LOCAL_COURSE_TEACHER_ROLES_UPGRADE_V1';
  root: string;
  socket: string;
  port: number;
  oldRuntimeFile: string;
  runtimeFile: string;
  issuerFile: string;
  backupFile: string;
  backupSha256: string;
}
const input = await privateJson<Input>(process.argv[2]);
assert.equal(input.kind, 'LOCAL_COURSE_TEACHER_ROLES_UPGRADE_V1');
for (const p of [input.root, join(input.root, 'data'), input.socket]) {
  const st = await lstat(p);
  assert.ok(st.isDirectory() && st.uid === process.getuid?.() && !(st.mode & 0o077));
  assert.equal(await realpath(p), p);
}
assert.equal(await realpath(input.backupFile), input.backupFile);
const archive = await open(input.backupFile, constants.O_RDONLY | constants.O_NOFOLLOW);
try {
  const before = await archive.stat();
  assert.ok(
    before.isFile() &&
      before.nlink === 1 &&
      before.uid === process.getuid?.() &&
      !(before.mode & 0o077),
  );
  const hash = createHash('sha256');
  for await (const chunk of archive.createReadStream({ autoClose: false })) hash.update(chunk);
  const after = await archive.stat();
  assert.equal(before.ino, after.ino);
  assert.equal(before.size, after.size);
  assert.equal(before.mtimeMs, after.mtimeMs);
  assert.equal(hash.digest('hex'), input.backupSha256);
} finally {
  await archive.close();
}
const oldRaw = await privateBytes(input.oldRuntimeFile),
  old = JSON.parse(oldRaw.toString()) as RuntimeInput;
const prior = await privateJson<{ body: ReadyReceipt; signature: string }>(
  join(old.stateDirectory, 'RECEIPT.json'),
);
const journal = await privateJson<{ instanceId: string; status: string; binding: string }>(
  join(old.stateDirectory, 'INSTALLATION.json'),
);
const authority = createPublicKey(old.receiptAuthority.publicKey);
assert.equal(
  digest(authority.export({ type: 'spki', format: 'der' })),
  old.receiptAuthority.spkiSha256,
);
assert.ok(
  verify(
    null,
    Buffer.from(JSON.stringify(prior.body)),
    authority,
    Buffer.from(prior.signature, 'base64'),
  ),
);
assert.equal(prior.body.instanceId, old.instanceId);
assert.equal(prior.body.status, 'READY');
assert.equal(prior.body.profilePin, old.profilePin);
assert.equal(journal.instanceId, old.instanceId);
assert.equal(journal.status, 'READY');
assert.equal(journal.binding, prior.body.runtimeBinding);
const oldProfileBytes = await privateBytes(old.profileFile);
assert.equal(digest(oldProfileBytes), old.profilePin);
const previous = JSON.parse(oldProfileBytes.toString()) as SourceProfile;
const x = await loadRuntime(input.runtimeFile),
  c = x.config;
assert.deepEqual(x.profile.provider, previous.provider);
assert.equal(c.instanceId, old.instanceId);
assert.equal(c.stateDirectory, old.stateDirectory);
assert.deepEqual(c.databases, old.databases);
assert.deepEqual(c.connections, old.connections);
assert.deepEqual(c.receiptAuthority, old.receiptAuthority);
const hashes: Record<string, string> = {};
for (const path of [
  old.tls.certificateFile,
  old.tls.privateKeyFile,
  ...(old.trustedProxy ? [old.trustedProxy.tokenFile] : []),
  ...Object.values(old.connections).flatMap((v) => [
    v.credentialFile,
    ...(v.caFile ? [v.caFile] : []),
  ]),
  ...(old.serviceEnvironment
    ? [old.serviceEnvironment.file, ...Object.keys(old.serviceEnvironment.files)]
    : []),
])
  hashes[path] = digest(await privateBytes(path));
assert.equal(digest(JSON.stringify({ raw: digest(oldRaw), hashes })), prior.body.runtimeBinding);
const issuer = createPrivateKey(await privateBytes(input.issuerFile));
assert.equal(issuer.asymmetricKeyType, 'ed25519');
assert.equal(
  digest(createPublicKey(issuer).export({ type: 'spki', format: 'der' })),
  c.receiptAuthority.spkiSha256,
);
const pools = await runtimePools(c),
  clients: Client[] = [];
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
        "SELECT current_setting('data_directory') AS path,current_setting('server_version_num')::int/10000 AS major",
      )
    ).rows[0];
    assert.deepEqual(identity, { path: join(input.root, 'data'), major: 18 });
    assert.equal(
      (await q.query('SELECT pg_try_advisory_lock($1) AS ok', [deploymentLock])).rows[0].ok,
      true,
    );
  }
  await verifyDatabaseSet(c, previous, pools, 'installed');
  changing = true;
  await saveJson(join(c.stateDirectory, 'INSTALLATION.json'), {
    ...journal,
    status: 'INSTALLING',
    phase: 'COURSE_TEACHER_ROLES',
    backupPin: input.backupSha256,
  });
  const business = clients[0];
  await business.query('BEGIN');
  try {
    await business.query('SET LOCAL ROLE zhiban_identity_owner');
    const teaching = await readFile(
      'lib/zhiban/infrastructure/teaching/postgres/migrations/0002_course_responsibility.sql',
      'utf8',
    );
    const content = await readFile(
      'docs/v2/candidates/course-teacher-roles/0006-course-teacher-roles.sql',
      'utf8',
    );
    await business.query(teaching);
    await business.query(
      "INSERT INTO zhiban_teaching.schema_migrations(version,checksum) VALUES('0002',$1)",
      [digest(teaching)],
    );
    await business.query(content);
    await business.query(
      "INSERT INTO zhiban_content.teacher_role_schema_migrations(version,checksum) VALUES('0006',$1)",
      [digest(content)],
    );
    await business.query(installationLedgerDefinition());
    await business.query('COMMIT');
  } catch (e) {
    await business.query('ROLLBACK');
    throw e;
  }
  await verifyDatabaseSet(c, x.profile, pools, 'installed');
  assert.equal(await businessLedger(pools.control), x.profile.businessLedger);
  assert.equal(await teacherRelationshipPublicProfile(pools.tenant), x.profile.teacherFingerprint);
  const body = {
    ...prior.body,
    profilePin: c.profilePin,
    runtimeBinding: x.binding,
    issuedAt: new Date().toISOString(),
    evidenceOrigin: 'LOCAL',
    githubActions: false,
    restoredFrom: {
      backupPin: input.backupSha256,
      instanceId: old.instanceId,
      deploymentId: prior.body.deploymentId,
    },
  };
  await saveJson(join(c.stateDirectory, 'RECEIPT.json'), {
    body,
    signature: sign(null, Buffer.from(JSON.stringify(body)), issuer).toString('base64'),
  });
  await saveJson(join(c.stateDirectory, 'INSTALLATION.json'), {
    ...journal,
    binding: x.binding,
    status: 'READY',
    phase: 'READY',
    backupPin: input.backupSha256,
  });
  console.log(
    JSON.stringify({
      status: 'READY',
      evidenceOrigin: 'LOCAL',
      githubActions: false,
      profilePin: c.profilePin,
      backupPin: input.backupSha256,
    }),
  );
} catch (e) {
  if (changing)
    await saveJson(join(c.stateDirectory, 'INSTALLATION.json'), {
      ...journal,
      status: 'FAILED',
      phase: 'COURSE_TEACHER_ROLES',
      backupPin: input.backupSha256,
    });
  throw e;
} finally {
  await Promise.all(clients.map((q) => q.end()));
  await Promise.all(Object.values(pools).map((p) => p.end()));
}
