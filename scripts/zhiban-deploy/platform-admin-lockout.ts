/** Offline recovery of the sole installed platform administrator. No HTTP or runtime grant. */
import { createPublicKey, timingSafeEqual, verify } from 'node:crypto';
import { join } from 'node:path';
import { lstat } from 'node:fs/promises';
import { Pool, type PoolClient } from 'pg';
import { v7 } from 'uuid';
import {
  deploymentLock,
  verifiedInstallationReceipt,
  verifyDatabaseSet,
} from '../../lib/zhiban/infrastructure/production/deployment';
import {
  check,
  digest,
  privateBytes,
  privateJson,
  saveJson,
} from '../../lib/zhiban/infrastructure/production/files';
import { Argon2PasswordHasher } from '../../lib/zhiban/infrastructure/identity/credentials/argon2-password-hasher';
import { LocalCompromisedPasswordScreening } from '../../lib/zhiban/infrastructure/identity/credentials/password-screening';
import { verifierMaterial } from '../../lib/zhiban/infrastructure/identity/credentials/verifier-material';

const purpose = 'SOLE_PLATFORM_ADMIN_LOCKOUT_V1';
const ttl = 30 * 60_000;
type Installation = Awaited<ReturnType<typeof verifiedInstallationReceipt>>;
export type PlatformMaintenanceEndpoint = { dataDirectory: string; port: number; socket: string };
type Anchor = {
  userId: string;
  userRevision: string;
  grantId: string;
  grantRevision: string;
  credentialId: string;
  credentialRevision: string;
  generation: string;
  epoch: string;
};
type Manifest = {
  kind: typeof purpose;
  commandId: string;
  instanceId: string;
  binding: string;
  database: string;
  systemIdentifier: string;
  endpoint: PlatformMaintenanceEndpoint;
  target: Anchor;
  operator: string;
  approver: string;
  issuedAt: number;
  expiresAt: number;
};
type Envelope = { manifest: Manifest; operatorSignature: string; approverSignature: string };

export function installedPlatformAuthorities(input: Installation) {
  const policy = input.config.membershipAuthority;
  check(
    policy &&
      policy.operator.reference !== policy.approver.reference &&
      policy.operator.spkiSha256 !== policy.approver.spkiSha256,
    'Independent installed authorities required',
  );
  for (const actor of [policy.operator, policy.approver]) {
    const key = createPublicKey(actor.publicKey);
    check(
      key.asymmetricKeyType === 'ed25519' &&
        digest(key.export({ type: 'spki', format: 'der' })) === actor.spkiSha256,
      'Installed authority pin mismatch',
    );
  }
  return policy;
}

export async function platformDatabaseIdentity(
  client: PoolClient,
  expected: PlatformMaintenanceEndpoint,
  input: Installation,
  offline: boolean,
) {
  const {
    rows: [facts],
  } = await client.query(
    `SELECT current_database() AS database, session_user::text AS actor,
      current_setting('data_directory') AS "dataDirectory", current_setting('port')::int AS port,
      current_setting('unix_socket_directories') AS socket, current_setting('server_version_num')::int AS version,
      current_setting('listen_addresses') AS listen, inet_client_addr() IS NULL AS local,
      (SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier"`,
  );
  check(
    facts.local &&
      facts.actor === 'postgres' &&
      (facts.listen === '' || (!offline && facts.listen === '127.0.0.1')) &&
      facts.database === input.config.databases.business &&
      facts.version >= 180000 &&
      facts.version < 190000 &&
      facts.dataDirectory === expected.dataDirectory &&
      facts.port === expected.port &&
      facts.socket === expected.socket,
    'Expected local PG18 instance required',
  );
  return facts.systemIdentifier as string;
}

async function target(client: PoolClient) {
  const { rows } = await client.query<Anchor>(
    `SELECT u.user_id AS "userId",u.repository_revision AS "userRevision",
      g.grant_id AS "grantId",g.repository_revision AS "grantRevision",
      s.active_credential_id AS "credentialId",s.repository_revision AS "credentialRevision",
      s.generation,s.security_epoch AS epoch
     FROM zhiban_identity.system_admin_grants g
     JOIN zhiban_identity.users u USING(user_id)
     LEFT JOIN zhiban_identity.credential_slots s USING(user_id)
     CROSS JOIN (SELECT floor(extract(epoch FROM statement_timestamp())*1000)::bigint AS at) clock
     WHERE u.status='ACTIVE' AND g.revoked_at IS NULL AND g.valid_from<=clock.at
       AND (g.valid_until IS NULL OR g.valid_until>clock.at)`,
  );
  check(
    rows.length === 1 && rows[0].credentialId,
    'Exactly one effective administrator with an active credential required',
  );
  return rows[0];
}

export async function withPlatformMaintenanceDatabase<T>(
  x: Installation,
  endpoint: PlatformMaintenanceEndpoint,
  offline: boolean,
  fn: (c: PoolClient) => Promise<T>,
) {
  const directory = await lstat(endpoint.socket);
  check(
    directory.isDirectory() &&
      !directory.isSymbolicLink() &&
      directory.uid === process.getuid?.() &&
      (directory.mode & 0o077) === 0,
    'Private database socket required',
  );
  if (offline) {
    const fence = await privateJson<{
      kind: string;
      instanceId: string;
      binding: string;
      status: string;
    }>(join(x.config.stateDirectory, 'MAINTENANCE.json'));
    check(
      fence.kind === 'ZHIBAN_MAINTENANCE_V1' &&
        fence.status === 'FENCED' &&
        fence.instanceId === x.config.instanceId &&
        fence.binding === x.binding,
      'Matching maintenance fence required',
    );
  }
  const pool = new Pool({
    host: endpoint.socket,
    port: endpoint.port,
    database: x.config.databases.business,
    user: 'postgres',
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
    options: '-c search_path=pg_catalog -c lock_timeout=3000',
  });
  const pools = Object.fromEntries(
    Object.entries(x.config.connections).map(([key, input]) => [
      key,
      new Pool({
        host: endpoint.socket,
        port: endpoint.port,
        user: input.role,
        database: input.database,
        connectionTimeoutMillis: 3000,
        statement_timeout: 10000,
      }),
    ]),
  ) as Parameters<typeof verifyDatabaseSet>[2];
  try {
    const c = await pool.connect();
    try {
      await platformDatabaseIdentity(c, endpoint, x, offline);
      if (offline) {
        check(
          (await c.query('SELECT pg_try_advisory_lock($1) AS acquired', [deploymentLock])).rows[0]
            .acquired,
          'Host or another maintenance operation is active',
        );
      } else {
        await c.query('SET default_transaction_read_only=on');
      }
      await verifyDatabaseSet(x.config, x.profile, pools, 'installed');
      return await fn(c);
    } finally {
      c.release(true);
    }
  } finally {
    await Promise.all([pool, ...Object.values(pools)].map((p) => p.end()));
  }
}

export async function proposePlatformAdminLockout(
  runtime: string,
  endpoint: PlatformMaintenanceEndpoint,
  output: string,
) {
  const x = await verifiedInstallationReceipt(runtime);
  const policy = installedPlatformAuthorities(x);
  await withPlatformMaintenanceDatabase(x, endpoint, false, async (c) => {
    const systemIdentifier = await platformDatabaseIdentity(c, endpoint, x, false);
    const anchor = await target(c);
    const issuedAt = Date.now();
    const manifest: Manifest = {
      kind: purpose,
      commandId: v7(),
      instanceId: x.config.instanceId,
      binding: x.binding,
      database: x.config.databases.business,
      systemIdentifier,
      endpoint,
      target: anchor,
      operator: policy.operator.reference,
      approver: policy.approver.reference,
      issuedAt,
      expiresAt: issuedAt + ttl,
    };
    await saveJson(output, manifest, true);
  });
}

function same(left: unknown, right: unknown) {
  return digest(JSON.stringify(left)) === digest(JSON.stringify(right));
}

export async function verifyPlatformAdminLockoutApproval(
  runtime: string,
  approvalFile: string,
  passwordFile: string,
) {
  const x = await verifiedInstallationReceipt(runtime);
  const policy = installedPlatformAuthorities(x);
  const e = await privateJson<Envelope>(approvalFile);
  const m = e.manifest;
  check(
    Object.keys(e).sort().join(',') === 'approverSignature,manifest,operatorSignature' &&
      m.kind === purpose &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(m.commandId) &&
      m.instanceId === x.config.instanceId &&
      m.binding === x.binding &&
      m.database === x.config.databases.business &&
      m.operator === policy.operator.reference &&
      m.approver === policy.approver.reference &&
      Number.isSafeInteger(m.issuedAt) &&
      Number.isSafeInteger(m.expiresAt) &&
      m.expiresAt - m.issuedAt === ttl,
    'Recovery approval binding rejected',
  );
  const manifest = Buffer.from(JSON.stringify(m));
  check(
    verify(
      null,
      manifest,
      createPublicKey(policy.operator.publicKey),
      Buffer.from(e.operatorSignature, 'base64'),
    ) &&
      verify(
        null,
        manifest,
        createPublicKey(policy.approver.publicKey),
        Buffer.from(e.approverSignature, 'base64'),
      ),
    'Two installed recovery signatures required',
  );
  const live = () =>
    check(m.issuedAt <= Date.now() && Date.now() < m.expiresAt, 'Recovery approval expired');
  live();
  const bytes = await privateBytes(passwordFile);
  try {
    const st = await lstat(passwordFile);
    check(
      st.uid === process.getuid?.() && (st.mode & 0o777) === 0o600 && bytes.length <= 1025,
      '0600 recovery password file required',
    );
  } finally {
    bytes.fill(0);
  }
  return { x, m, live };
}

export async function applyPlatformAdminLockout(
  runtime: string,
  approvalFile: string,
  passwordFile: string,
) {
  const { x, m, live } = await verifyPlatformAdminLockoutApproval(
    runtime,
    approvalFile,
    passwordFile,
  );
  const bytes = await privateBytes(passwordFile);
  const corpus = x.config.identity.corpus;
  const actual = Buffer.from(digest(JSON.stringify(corpus.values)), 'hex');
  const pin = Buffer.from(corpus.expectedDigest, 'hex');
  check(
    pin.length === actual.length && timingSafeEqual(pin, actual),
    'Password corpus pin rejected',
  );
  const hasher = new Argon2PasswordHasher(new LocalCompromisedPasswordScreening(corpus.values));
  const verifier = await (async () => {
    try {
      return verifierMaterial(await hasher.hash(bytes.toString('utf8').replace(/\r?\n$/, '')));
    } finally {
      bytes.fill(0);
    }
  })();

  return withPlatformMaintenanceDatabase(x, m.endpoint, true, async (c) => {
    check(
      (await platformDatabaseIdentity(c, m.endpoint, x, true)) === m.systemIdentifier,
      'Recovery database changed',
    );
    await c.query('BEGIN');
    try {
      // The host is stopped. The table lock prevents a competing system grant change.
      const t = m.target;
      await c.query('SELECT user_id FROM zhiban_identity.users WHERE user_id=$1 FOR UPDATE', [
        t.userId,
      ]);
      await c.query('LOCK TABLE zhiban_identity.system_admin_grants IN SHARE MODE');
      await c.query(
        'SELECT user_id FROM zhiban_identity.credential_slots WHERE user_id=$1 FOR UPDATE',
        [t.userId],
      );
      check(same(await target(c), t), 'Administrator or credential changed during recovery');
      live();
      const {
        rows: [{ at }],
      } = await c.query<{ at: string }>(
        'SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS at',
      );
      const credentialId = v7();
      const revision = (BigInt(t.credentialRevision) + BigInt(1)).toString();
      const generation = (BigInt(t.generation) + BigInt(1)).toString();
      const epoch = (BigInt(t.epoch) + BigInt(1)).toString();
      const slot = await c.query(
        'UPDATE zhiban_identity.credential_slots SET active_credential_id=$1,generation=$2,repository_revision=$3,security_epoch=$4,updated_at=$5 WHERE user_id=$6 AND repository_revision=$7',
        [credentialId, generation, revision, epoch, at, t.userId, t.credentialRevision],
      );
      check(slot.rowCount === 1, 'Stale credential slot');
      const old = await c.query(
        "UPDATE zhiban_identity.credentials SET status='REPLACED',verifier_material=NULL,slot_revision=$1,updated_at=$2,replaced_at=$2,replaced_by_credential_id=$3 WHERE user_id=$4 AND credential_id=$5 AND status='ACTIVE'",
        [revision, at, credentialId, t.userId, t.credentialId],
      );
      check(old.rowCount === 1, 'Stale credential');
      await c.query(
        "INSERT INTO zhiban_identity.credentials(credential_id,user_id,credential_type,generation,status,slot_revision,verifier_material,created_at,updated_at) VALUES($1,$2,'PASSWORD',$3,'ACTIVE',$4,$5,$6,$6)",
        [credentialId, t.userId, generation, revision, verifier, at],
      );
      const revoked = await c.query<{ session_id: string }>(
        'UPDATE zhiban_identity.sessions SET revoked_at=$1,repository_revision=repository_revision+1 WHERE user_id=$2 AND revoked_at IS NULL RETURNING session_id',
        [at, t.userId],
      );
      const record = (event: string, payload: object) =>
        c.query(
          `INSERT INTO zhiban_identity.audit_events(event_shape_version,event_type,event_scope,occurred_at,actor_type,actor_service_code,request_id,reason,subject_user_id,event_payload)
         VALUES(1,$1,'GLOBAL',$2,'SERVICE','platform_admin_lockout',$3,'ACCOUNT_RECOVERY',$4,$5)`,
          [event, at, m.commandId, t.userId, JSON.stringify(payload)],
        );
      await record('CREDENTIAL_REPLACED', {
        priorCredentialId: t.credentialId,
        credentialId,
        repositoryRevisionBefore: t.credentialRevision,
        repositoryRevisionAfter: revision,
        securityEpochBefore: t.epoch,
        securityEpochAfter: epoch,
      });
      for (const row of revoked.rows)
        await record('SESSION_REVOKED', { sessionId: row.session_id });
      live();
      check((await c.query('COMMIT')).command === 'COMMIT', 'Recovery commit rejected');
      return {
        commandId: m.commandId,
        userId: t.userId,
        revision,
        revokedSessions: revoked.rowCount,
      };
    } catch (error) {
      await c.query('ROLLBACK').catch(() => {});
      throw error;
    }
  });
}
