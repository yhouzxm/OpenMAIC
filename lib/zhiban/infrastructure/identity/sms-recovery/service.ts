import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import type { AuthenticatedRequestHandle } from '@/lib/zhiban/application/identity/use-cases/authentication';
import { IdentityAuthentication } from '../composition/authentication';
import { accountLoginName } from '../composition/identifier';
import { IdentityIds } from '../composition/ids';
import { observedTransport } from '../composition/admission';
import { audit, changed, now, run, type Client } from '../composition/support';
import { verifierMaterial } from '../credentials/verifier-material';
import { verifiedPhoneDigest } from './phone';
export { mainlandMobile } from './phone';

export type SmsSender = (phone: string, code: string) => Promise<void>;
type Purpose = 'BIND' | 'RESET';
type Challenge = {
  user_id: string;
  purpose: Purpose;
  phone_digest: string;
  code_digest: string;
  slot_revision: string;
  expires_at: string;
  attempts: number;
};
export class SmsRecovery {
  private readonly ids = new IdentityIds();
  constructor(
    private readonly pool: Pool,
    private readonly identity: IdentityAuthentication,
    private readonly key: Uint8Array,
    private readonly send: SmsSender,
  ) {}

  private digest(scope: string, ...values: string[]) {
    return createHmac('sha256', this.key)
      .update(JSON.stringify([scope, ...values]))
      .digest('hex');
  }

  // Synthetic and eligible requests spend the same admission budget, even when no SMS is sent.
  private reserve(ip: string, phone: string, locator: string) {
    return run(this.pool, async (client) => {
      const at = await now(client);
      const window = Math.floor(at / 900000) * 900000;
      await client.query(
        'DELETE FROM zhiban_account_opening.sms_admissions WHERE window_start < $1',
        [window - 900000],
      );
      await client.query(
        'DELETE FROM zhiban_account_opening.sms_challenges WHERE expires_at <= $1',
        [at],
      );
      for (const [scope, value, maximum] of [
        ['global', '', 120],
        ['network', ip, 15],
        ['phone', phone, 3],
        ['account', locator, 4],
      ] as const) {
        const result = await client.query(
          `INSERT INTO zhiban_account_opening.sms_admissions AS b(key, window_start, used) VALUES($1,$2,1)
           ON CONFLICT(key,window_start) DO UPDATE SET used=b.used+1 WHERE b.used<$3`,
          [this.digest('admission', scope, value), window, maximum],
        );
        if (result.rowCount !== 1) return false;
      }
      return true;
    });
  }

  private add(
    client: Client,
    id: string,
    code: string,
    purpose: Purpose,
    user: string,
    revision: string,
    phone: string,
    at: number,
    session: string | null = null,
  ) {
    return client.query(
      `INSERT INTO zhiban_account_opening.sms_challenges
       (id,purpose,user_id,session_digest,phone_digest,code_digest,slot_revision,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        id,
        purpose,
        user,
        session ? this.digest('session', session) : null,
        phone,
        this.digest('code', id, code),
        revision,
        at + 300000,
      ],
    );
  }

  private deliver(phone: string, code: string) {
    // Do not wait on the provider in the response path or return provider/recipient details.
    setImmediate(() => {
      void this.send(phone, code).catch(() => console.warn('SMS_RECOVERY_DELIVERY_FAILED'));
    });
  }

  async beginBinding(
    handle: AuthenticatedRequestHandle,
    phone: string,
    password: string,
    ip: string,
  ) {
    const id = randomUUID(),
      code = String(randomInt(100000, 1000000));
    const token = verifiedPhoneDigest(this.key, phone);
    const owner = await this.identity.me(handle);
    if (!(await this.reserve(ip, token, owner.userId))) return null;
    // Require a user-chosen secret before enrolling a recovery method.
    if (/^Ouchn@[0-9]{8}$/.test(password)) return null;
    const accepted = await this.identity.smsEnrollment(
      handle,
      async (client, subject) => {
        const existing = await client.query(
          'SELECT 1 FROM zhiban_account_opening.sms_phones WHERE user_id=$1 OR phone_digest=$2',
          [subject.user, token],
        );
        if (existing.rowCount) return false;
        await this.add(
          client,
          id,
          code,
          'BIND',
          subject.user,
          subject.revision,
          token,
          subject.at,
          subject.session,
        );
        return true;
      },
      { password, transport: observedTransport(ip) },
    );
    if (!accepted) return null;
    this.deliver(phone, code);
    return id;
  }

  bindingStatus(handle: AuthenticatedRequestHandle) {
    return this.identity.smsEnrollment(
      handle,
      async (client, subject) =>
        (
          await client.query('SELECT 1 FROM zhiban_account_opening.sms_phones WHERE user_id=$1', [
            subject.user,
          ])
        ).rowCount === 1,
    );
  }

  async beginReset(identifier: unknown, phone: string, ip: string) {
    const id = randomUUID(),
      code = String(randomInt(100000, 1000000));
    const login = accountLoginName(identifier);
    const token = verifiedPhoneDigest(this.key, phone);
    if (!(await this.reserve(ip, token, login?.toLowerCase() ?? 'invalid'))) return id;
    const eligible = await run(this.pool, async (client) => {
      if (!login) return false;
      const account = await client.query<{ user_id: string; revision: string }>(
        `SELECT p.user_id,s.repository_revision::text AS revision
         FROM zhiban_account_opening.sms_phones p JOIN zhiban_identity.credential_slots s USING(user_id)
         WHERE p.user_id=zhiban_account_opening.account_login($1) AND p.phone_digest=$2
           AND s.active_credential_id IS NOT NULL`,
        [login, token],
      );
      const subject = account.rows[0];
      if (!subject || !(await this.eligible(client, subject.user_id))) return false;
      await this.add(
        client,
        id,
        code,
        'RESET',
        subject.user_id,
        subject.revision,
        token,
        await now(client),
      );
      return true;
    });
    if (eligible) this.deliver(phone, code);
    return id;
  }

  private async eligible(client: Client, user: string) {
    return (
      (
        await client.query<{ allowed: boolean }>(
          'SELECT zhiban_account_opening.sms_subject_lock($1) AS allowed',
          [user],
        )
      ).rows[0]?.allowed === true
    );
  }

  // Wrong codes consume attempts in a committed transaction. No password hashing is done for wrong codes.
  private async attempt(
    client: Client,
    id: string,
    purpose: Purpose,
    code: string,
    subject: { user: string; session: string } | null = null,
  ) {
    const result = await client.query<Challenge>(
      `UPDATE zhiban_account_opening.sms_challenges SET attempts=attempts+1
       WHERE id=$1 AND purpose=$2 AND expires_at>$3 AND attempts<5
         AND ($4::uuid IS NULL OR (user_id=$4 AND session_digest=$5))
       RETURNING *`,
      [
        id,
        purpose,
        await now(client),
        subject?.user ?? null,
        subject ? this.digest('session', subject.session) : null,
      ],
    );
    const row = result.rows[0];
    return row &&
      timingSafeEqual(
        Buffer.from(row.code_digest, 'hex'),
        Buffer.from(this.digest('code', id, code), 'hex'),
      )
      ? row
      : null;
  }

  async confirmBinding(handle: AuthenticatedRequestHandle, id: string, code: string) {
    return this.identity.smsEnrollment(handle, async (client, subject) => {
      const challenge = await this.attempt(client, id, 'BIND', code, subject);
      if (!challenge || challenge.slot_revision !== subject.revision) return false;
      await client.query('DELETE FROM zhiban_account_opening.sms_challenges WHERE id=$1', [id]);
      const inserted = await client.query(
        `INSERT INTO zhiban_account_opening.sms_phones(user_id,phone_digest,verified_at)
         VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
        [subject.user, challenge.phone_digest, await now(client)],
      );
      return inserted.rowCount === 1;
    });
  }

  async reset(id: string, code: string, password: string, requestId: string) {
    const challenge = await run(this.pool, (client) => this.attempt(client, id, 'RESET', code));
    if (!challenge) return false;
    const verifier = await this.identity.hashInitialPassword(password);
    return run(this.pool, async (client) => {
      const subject = challenge.user_id;
      if (!(await this.eligible(client, subject))) return false;
      await client.query(
        "SELECT pg_advisory_xact_lock_shared(hashtextextended('zhiban-session-user:' || $1::text,0))",
        [subject],
      );
      const slot = (
        await client.query<{
          active_credential_id: string | null;
          repository_revision: string;
          generation: string;
          security_epoch: string;
        }>(
          'SELECT active_credential_id,repository_revision,generation,security_epoch FROM zhiban_identity.credential_slots WHERE user_id=$1 FOR UPDATE',
          [subject],
        )
      ).rows[0];
      if (!slot?.active_credential_id || slot.repository_revision !== challenge.slot_revision)
        return false;
      const at = await now(client);
      const consumed = await client.query(
        `DELETE FROM zhiban_account_opening.sms_challenges
         WHERE id=$1 AND purpose='RESET' AND user_id=$2 AND expires_at>$3 AND slot_revision=$4
         AND EXISTS(SELECT 1 FROM zhiban_account_opening.sms_phones p WHERE p.user_id=$2 AND p.phone_digest=$5)`,
        [id, subject, at, slot.repository_revision, challenge.phone_digest],
      );
      if (consumed.rowCount !== 1) return false;

      const newId = this.ids.nextCredentialId();
      const generation = String(BigInt(slot.generation) + BigInt(1)),
        revision = String(BigInt(slot.repository_revision) + BigInt(1));
      const epoch = String(BigInt(slot.security_epoch) + BigInt(1));
      changed(
        await client.query(
          `UPDATE zhiban_identity.credential_slots SET active_credential_id=$1,generation=$2,repository_revision=$3,
         security_epoch=$4,updated_at=$5 WHERE user_id=$6 AND repository_revision=$7`,
          [newId, generation, revision, epoch, at, subject, slot.repository_revision],
        ),
        'UPDATE',
      );
      changed(
        await client.query(
          `UPDATE zhiban_identity.credentials SET status='REPLACED',verifier_material=NULL,slot_revision=$1,
         updated_at=$2,replaced_at=$2,replaced_by_credential_id=$3 WHERE user_id=$4 AND credential_id=$5 AND status='ACTIVE'`,
          [revision, at, newId, subject, slot.active_credential_id],
        ),
        'UPDATE',
      );
      changed(
        await client.query(
          `INSERT INTO zhiban_identity.credentials(credential_id,user_id,credential_type,generation,status,
          slot_revision,verifier_material,created_at,updated_at) VALUES($1,$2,'PASSWORD',$3,'ACTIVE',$4,$5,$6,$6)`,
          [newId, subject, generation, revision, verifierMaterial(verifier), at],
        ),
        'INSERT',
      );
      await audit(
        client,
        'CREDENTIAL_REPLACED',
        subject,
        at,
        { user: subject },
        requestId,
        {
          priorCredentialId: slot.active_credential_id,
          credentialId: newId,
          repositoryRevisionBefore: slot.repository_revision,
          repositoryRevisionAfter: revision,
          securityEpochBefore: slot.security_epoch,
          securityEpochAfter: epoch,
        },
        'ACCOUNT_RECOVERY',
      );
      return true;
    });
  }
}
