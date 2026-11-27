/** Appoint a new platform administrator on an existing local installation under dual control. */
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { dirname } from 'node:path';
import type { PoolClient } from 'pg';
import { v7 } from 'uuid';
import { userId, systemAdminGrantId } from '../../lib/zhiban/domain/identity';
import { verifiedInstallationReceipt } from '../../lib/zhiban/infrastructure/production/deployment';
import {
  check,
  digest,
  privateDirectory,
  privateJson,
  saveJson,
} from '../../lib/zhiban/infrastructure/production/files';
import { Argon2PasswordHasher } from '../../lib/zhiban/infrastructure/identity/credentials/argon2-password-hasher';
import { LocalCompromisedPasswordScreening } from '../../lib/zhiban/infrastructure/identity/credentials/password-screening';
import { verifierMaterial } from '../../lib/zhiban/infrastructure/identity/credentials/verifier-material';
import {
  installedPlatformAuthorities,
  platformDatabaseIdentity,
  withPlatformMaintenanceDatabase,
  type PlatformMaintenanceEndpoint,
} from './platform-admin-lockout';

const purpose = 'ADDITIONAL_PLATFORM_ADMIN_APPOINTMENT_V1';
const lifetime = 30 * 60_000;

type Manifest = {
  kind: typeof purpose;
  commandId: string;
  instanceId: string;
  binding: string;
  database: string;
  systemIdentifier: string;
  endpoint: PlatformMaintenanceEndpoint;
  administrationDigest: string;
  recipientReference: string;
  userId: string;
  grantId: string;
  operator: string;
  approver: string;
  issuedAt: number;
  expiresAt: number;
};
type Envelope = { manifest: Manifest; operatorSignature: string; approverSignature: string };

function assertRecipient(reference: string) {
  check(
    typeof reference === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/.test(reference),
    'Appointment recipient reference rejected',
  );
}

async function administrationDigest(c: PoolClient) {
  const anchor = await c.query(
    "SELECT target_user_id, system_admin_grant_id FROM zhiban_identity.identity_platform_bootstrap WHERE singleton_key='PLATFORM' AND repository_revision=2",
  );
  check(anchor.rowCount === 1, 'Completed original platform bootstrap required');
  const { rows } = await c.query(
    `SELECT g.grant_id,g.user_id,g.repository_revision,g.valid_from,g.valid_until,g.revoked_at,
      u.status,u.repository_revision AS user_revision
      FROM zhiban_identity.system_admin_grants AS g
      JOIN zhiban_identity.users AS u USING(user_id) ORDER BY g.grant_id`,
  );
  check(
    rows.some((row) => row.grant_id === anchor.rows[0].system_admin_grant_id),
    'Original grant history required',
  );
  return digest(JSON.stringify([anchor.rows[0], rows]));
}

export async function proposePlatformAdminAppointment(
  runtime: string,
  endpoint: PlatformMaintenanceEndpoint,
  recipientReference: string,
  output: string,
) {
  assertRecipient(recipientReference);
  const x = await verifiedInstallationReceipt(runtime);
  const policy = installedPlatformAuthorities(x);
  await withPlatformMaintenanceDatabase(x, endpoint, false, async (c) => {
    const systemIdentifier = await platformDatabaseIdentity(c, endpoint, x, false);
    const currentAdministration = await administrationDigest(c);
    const issuedAt = Date.now();
    const manifest: Manifest = {
      kind: purpose,
      commandId: v7(),
      instanceId: x.config.instanceId,
      binding: x.binding,
      database: x.config.databases.business,
      systemIdentifier,
      endpoint,
      administrationDigest: currentAdministration,
      recipientReference,
      userId: v7(),
      grantId: v7(),
      operator: policy.operator.reference,
      approver: policy.approver.reference,
      issuedAt,
      expiresAt: issuedAt + lifetime,
    };
    await saveJson(output, manifest, true);
  });
}

async function approvedAppointment(runtime: string, approvalFile: string) {
  const x = await verifiedInstallationReceipt(runtime);
  const policy = installedPlatformAuthorities(x);
  const envelope = await privateJson<Envelope>(approvalFile);
  check(
    Object.keys(envelope).sort().join(',') === 'approverSignature,manifest,operatorSignature',
    'Appointment envelope rejected',
  );
  const m = envelope.manifest;
  check(
    m?.kind === purpose &&
      m.instanceId === x.config.instanceId &&
      m.binding === x.binding &&
      m.database === x.config.databases.business &&
      m.operator === policy.operator.reference &&
      m.approver === policy.approver.reference &&
      Number.isSafeInteger(m.issuedAt) &&
      Number.isSafeInteger(m.expiresAt) &&
      m.expiresAt - m.issuedAt === lifetime &&
      /^[0-9a-f]{64}$/.test(m.administrationDigest),
    'Appointment approval binding rejected',
  );
  check(
    new Set([userId(m.commandId), userId(m.userId), systemAdminGrantId(m.grantId)]).size === 3,
    'Distinct appointment identities required',
  );
  assertRecipient(m.recipientReference);
  const canonical = Buffer.from(JSON.stringify(m));
  check(
    verify(
      null,
      canonical,
      createPublicKey(policy.operator.publicKey),
      Buffer.from(envelope.operatorSignature, 'base64'),
    ) &&
      verify(
        null,
        canonical,
        createPublicKey(policy.approver.publicKey),
        Buffer.from(envelope.approverSignature, 'base64'),
      ),
    'Two installed appointment signatures required',
  );
  const fresh = () =>
    check(m.issuedAt <= Date.now() && Date.now() < m.expiresAt, 'Appointment approval expired');
  fresh();
  return { x, m, fresh };
}

export async function preflightPlatformAdminAppointment(runtime: string, approvalFile: string) {
  const { x, m } = await approvedAppointment(runtime, approvalFile);
  await withPlatformMaintenanceDatabase(x, m.endpoint, false, async (c) => {
    check(
      (await platformDatabaseIdentity(c, m.endpoint, x, false)) === m.systemIdentifier,
      'Appointment database changed',
    );
    check(
      (await administrationDigest(c)) === m.administrationDigest,
      'System administrator roster changed',
    );
  });
}

export async function applyPlatformAdminAppointment(
  runtime: string,
  approvalFile: string,
  credentialFile: string,
) {
  const { x, m, fresh } = await approvedAppointment(runtime, approvalFile);
  const corpus = x.config.identity.corpus;
  check(
    digest(JSON.stringify(corpus.values)) === corpus.expectedDigest,
    'Password corpus pin rejected',
  );
  await privateDirectory(dirname(credentialFile));
  const password = randomBytes(32).toString('base64url');
  const hasher = new Argon2PasswordHasher(new LocalCompromisedPasswordScreening(corpus.values));
  const verifier = verifierMaterial(await hasher.hash(password));
  return withPlatformMaintenanceDatabase(x, m.endpoint, true, async (c) => {
    check(
      (await platformDatabaseIdentity(c, m.endpoint, x, true)) === m.systemIdentifier,
      'Appointment database changed',
    );
    await c.query('BEGIN');
    try {
      await c.query('LOCK TABLE zhiban_identity.system_admin_grants IN SHARE ROW EXCLUSIVE MODE');
      check(
        (await administrationDigest(c)) === m.administrationDigest,
        'System administrator roster changed',
      );
      fresh();
      const {
        rows: [{ at }],
      } = await c.query<{ at: string }>(
        'SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS at',
      );
      const credentialId = v7();
      await c.query(
        "INSERT INTO zhiban_identity.users(user_id,status,created_at,updated_at,repository_revision) VALUES($1,'ACTIVE',$2,$2,1)",
        [m.userId, at],
      );
      await c.query(
        'INSERT INTO zhiban_identity.system_admin_grants(grant_id,user_id,created_at,valid_from,repository_revision) VALUES($1,$2,$3,$3,1)',
        [m.grantId, m.userId, at],
      );
      await c.query(
        "INSERT INTO zhiban_identity.credential_slots(user_id,credential_type,active_credential_id,generation,repository_revision,security_epoch,created_at,updated_at) VALUES($1,'PASSWORD',$2,1,1,1,$3,$3)",
        [m.userId, credentialId, at],
      );
      await c.query(
        "INSERT INTO zhiban_identity.credentials(credential_id,user_id,credential_type,generation,status,slot_revision,verifier_material,created_at,updated_at) VALUES($1,$2,'PASSWORD',1,'ACTIVE',1,$3,$4,$4)",
        [credentialId, m.userId, verifier, at],
      );
      for (const [event, payload] of [
        ['USER_CREATED', {}],
        ['SYSTEM_ADMIN_GRANT_GRANTED', { grantId: m.grantId }],
        [
          'CREDENTIAL_CREATED',
          { credentialId, repositoryRevisionAfter: '1', securityEpochAfter: '1' },
        ],
      ] as const) {
        await c.query(
          `INSERT INTO zhiban_identity.audit_events(event_shape_version,event_type,event_scope,occurred_at,actor_type,actor_service_code,request_id,reason,subject_user_id,event_payload)
           VALUES(1,$1,'GLOBAL',$2,'SERVICE','platform_admin_appointment',$3,'ADMIN_REQUEST',$4,$5)`,
          [event, at, m.commandId, m.userId, JSON.stringify(payload)],
        );
      }
      // Finish database checks before staging the password. Retain it if commit acknowledgement is lost.
      await c.query('SET CONSTRAINTS ALL IMMEDIATE');
      await saveJson(credentialFile, { userId: m.userId, password }, true);
      fresh();
      check((await c.query('COMMIT')).command === 'COMMIT', 'Appointment commit rejected');
      return { commandId: m.commandId, userId: m.userId, grantId: m.grantId, credentialFile };
    } catch (error) {
      await c.query('ROLLBACK').catch(() => {});
      throw error;
    }
  });
}
