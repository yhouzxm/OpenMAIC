import { createHmac } from 'node:crypto';
import { v7 } from 'uuid';
import type { Pool } from 'pg';
import type { AuthenticatedRequestHandle } from '@/lib/zhiban/application/identity/use-cases/authentication';
import { academicId, academicRevision, requireAcademic } from '@/lib/zhiban/domain/academic/model';
import { User, userId } from '@/lib/zhiban/domain/identity';
import {
  accountImportRows,
  exact,
  excelSubjectPrefix,
  ticketDigest,
} from '@/lib/zhiban/domain/onboarding/model';
import type { IdentityAuthentication } from '../identity/composition/authentication';
import { audit, now, type Client } from '../identity/composition/support';
import { controlTransaction } from '../identity/postgres/transactions';
import { writeUserOnClient } from '../identity/postgres/repositories/user';

import { institutionAdminLogin } from '../identity/composition/identifier';
import { observeOperation } from '../identity/composition/refusals';
import { validSecret } from '../identity/credentials/argon2-password-hasher';
import { verifierMaterial } from '../identity/credentials/verifier-material';
import { importedContact } from '@/lib/zhiban/domain/onboarding/imported-contact';
import {
  birthPassword,
  importedIdentitySummary,
} from '@/lib/zhiban/domain/onboarding/birth-password';

import { documentTypes } from '@/lib/zhiban/domain/profile/model';

type OpeningRow = {
  id: string;
  login_reference: string;
  name: string;
  role: 'STUDENT' | 'TEACHER';
  revision: string;
  state: 'PENDING' | 'WITHDRAWN' | 'READY' | 'CLAIMED';
  user_id: string | null;
  issued_by: string | null;
  expires_at: string | null;
};

export class AccountOpening {
  constructor(
    private readonly pool: Pool,
    private readonly identity: IdentityAuthentication,
    private readonly ticketKey: Uint8Array,
    private readonly rosterPool: Pool,
  ) {}

  private async platformMembers(
    c: Client,
    tenant: string,
    actor: string,
    query: string,
    after: string | null,
  ) {
    // Authority is locked on the control connection. Use the existing RLS-bound
    // academic role for directory names, without granting either pool new access.
    return controlTransaction(
      this.rosterPool,
      async (directory) => {
        await directory.query("SELECT set_config('app.tenant_id',$1,true)", [tenant]);
        const matches = query
          ? (
              await directory.query<{ id: string }>(
                `SELECT membership_id AS id FROM zhiban_academic.people
            WHERE tenant_id=$1 AND ($2::uuid IS NULL OR membership_id>$2)
              AND strpos(lower(display_name),lower($3))>0
            ORDER BY membership_id LIMIT 21`,
                [tenant, after, query],
              )
            ).rows.map(({ id }) => id)
          : [];
        const { rows } = await c.query<{
          userId: string;
          memberId: string | null;
          cursorId: string;
          name: string;
        }>('SELECT * FROM zhiban_account_opening.platform_members($1,$2,$3,$4,$5)', [
          tenant,
          actor,
          query,
          after,
          matches,
        ]);
        const page = rows.slice(0, 20);
        const accounts = await c.query<{ userId: string; login: string | null }>(
          'SELECT * FROM zhiban_account_opening.platform_account_names($1,$2)',
          [tenant, page.map((member) => member.userId)],
        );
        const logins = new Map(accounts.rows.map(({ userId, login }) => [userId, login]));
        const imported = await c.query<{ user_id: string; login: string }>(
          'SELECT user_id,login FROM zhiban_account_opening.imported_accounts WHERE tenant_id=$1 AND user_id=ANY($2::uuid[])',
          [tenant, page.map((member) => member.userId)],
        );
        for (const row of imported.rows) logins.set(row.user_id, row.login);
        const directAdmins = await c.query<{ user_id: string }>(
          'SELECT user_id FROM zhiban_account_opening.institution_admin_accounts WHERE tenant_id=$1 AND user_id=ANY($2::uuid[])',
          [tenant, page.map((member) => member.userId)],
        );
        const deletable = new Set(directAdmins.rows.map(({ user_id }) => user_id));
        const names = (
          await directory.query<{ id: string; name: string }>(
            'SELECT membership_id AS id,display_name AS name FROM zhiban_academic.people WHERE tenant_id=$1 AND membership_id=ANY($2::uuid[])',
            [tenant, page.flatMap(({ memberId }) => (memberId ? [memberId] : []))],
          )
        ).rows;
        const byId = new Map(names.map(({ id, name }) => [id, name]));
        return {
          rows: page.map(({ cursorId: _cursorId, ...member }) => ({
            ...member,
            name: (member.memberId && byId.get(member.memberId)) || member.name,
            login: logins.get(member.userId) ?? null,
            deletable: deletable.has(member.userId),
          })),
          next: rows.length > 20 ? page[19].cursorId : null,
        };
      },
      'REPEATABLE_READ_READ_ONLY',
    );
  }

  private ticket(tenant: string, id: string, revision: string) {
    return (
      'v2_' +
      id +
      '.' +
      createHmac('sha256', this.ticketKey)
        .update(JSON.stringify(['zhiban-delegated-opening-v1', tenant, id, revision]))
        .digest('base64url')
    );
  }

  private async authority(c: Client, tenant: string, actor: string, at: number) {
    const space = (
      await c.query<{ display_name: string }>(
        "SELECT display_name FROM zhiban_identity.tenants WHERE tenant_id=$1 AND status='ACTIVE' FOR SHARE",
        [tenant],
      )
    ).rows[0];
    requireAcademic(space, 'FORBIDDEN');
    const platform =
      (
        await c.query(
          'SELECT grant_id FROM zhiban_identity.system_admin_grants WHERE user_id=$1 AND revoked_at IS NULL AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>$2) ORDER BY grant_id LIMIT 1 FOR SHARE',
          [actor, at],
        )
      ).rows.length === 1;
    const admin = platform
      ? null
      : (
          await c.query<{ member_id: string; grant_id: string }>(
            'SELECT * FROM zhiban_account_opening.current_admin($1,$2,$3)',
            [tenant, actor, at],
          )
        ).rows[0];
    requireAcademic(platform || admin, 'FORBIDDEN');
    const delegation =
      admin &&
      (
        await c.query<{ revision: string }>(
          'SELECT revision::text FROM zhiban_account_opening.delegations WHERE tenant_id=$1 AND member_id=$2 AND role_grant_id=$3 AND enabled FOR SHARE',
          [tenant, admin.member_id, admin.grant_id],
        )
      ).rows[0];
    return {
      platform,
      mode: platform || delegation ? 'DIRECT' : 'REQUEST',
      revision: delegation?.revision ?? null,
      organization: space.display_name,
    };
  }

  async execute(
    handle: AuthenticatedRequestHandle,
    tenant: string,
    input: Record<string, unknown>,
  ) {
    const security = await this.identity.membershipSecurity();
    const actor = security.actor(handle);
    const manualOpening = input.type === 'CREATE_ORDINARY_USER';
    if (manualOpening || input.type === 'IMPORT_USERS') {
      exact(
        input,
        manualOpening
          ? ['type', 'row', 'mode', 'revision']
          : ['type', 'rows', 'mode', 'revision', 'commit'],
      );
      const sourceRows = manualOpening ? [input.row] : input.rows;
      const commit = manualOpening ? true : input.commit;
      requireAcademic(
        typeof commit === 'boolean' &&
          Array.isArray(sourceRows) &&
          sourceRows.length > 0 &&
          sourceRows.length <= 20,
      );
      const access = await controlTransaction(this.pool, async (client) => {
        await security.assertSession(client, handle);
        return this.authority(client, tenant, actor, await now(client));
      });
      requireAcademic(
        access.mode === 'DIRECT' &&
          input.mode === access.mode &&
          input.revision === access.revision,
        'FORBIDDEN',
      );
      const stripped = sourceRows.map((raw) => {
        requireAcademic(raw !== null && typeof raw === 'object' && !Array.isArray(raw));
        const value = raw as Record<string, unknown>;
        const explicitPassword = manualOpening && Object.hasOwn(value, 'initialPassword');
        exact(value, [
          'organization',
          'name',
          'loginName',
          'role',
          'status',
          'identityType',
          explicitPassword ? 'initialPassword' : 'identityNumber',
          ...['phone', 'email'].filter((k) => Object.hasOwn(value, k)),
        ]);
        const { identityType, identityNumber, initialPassword, phone, email, ...row } = value;
        const validDocument = documentTypes.find((type) => type === identityType);
        const identitySummary = explicitPassword
          ? null
          : importedIdentitySummary(identityType, identityNumber);
        const password = explicitPassword
          ? initialPassword
          : birthPassword(identityType, identityNumber);
        requireAcademic(validSecret(password, true));
        requireAcademic(
          explicitPassword
            ? validDocument !== undefined &&
                validDocument !== '身份证' &&
                !/^Ouchn@[0-9]{8}$/.test(password)
            : identitySummary !== null,
        );
        const contact = importedContact(phone, email);
        if (manualOpening)
          requireAcademic(
            contact.phone && /^(?:1[3-9][0-9]{9}|\+[1-9][0-9]{7,14})$/.test(contact.phone),
          );
        return { row, password, identitySummary, contact, validDocument };
      });
      const commands = accountImportRows(
        stripped.map(({ row }) => row),
        access.organization,
      );
      const rows = [];
      for (const [index, command] of commands.entries()) {
        const hashed = commit
          ? await observeOperation(() =>
              this.identity.hashInitialPassword(stripped[index].password),
            )
          : null;
        requireAcademic(!hashed || hashed.ok || hashed.refusal !== 'PASSWORD_POLICY_REJECTED');
        requireAcademic(!hashed || hashed.ok, 'UNAVAILABLE');
        const row = await controlTransaction(this.pool, async (client) => {
          await security.assertSession(client, handle);
          const current = await this.authority(client, tenant, actor, await now(client));
          requireAcademic(
            current.mode === 'DIRECT' && current.revision === access.revision,
            'FORBIDDEN',
          );
          if (!commit) return { state: 'NEW' };
          const entry = stripped[index];
          const result = await client.query<{ state: string }>(
            entry.identitySummary
              ? 'SELECT zhiban_account_opening.import_user($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS state'
              : 'SELECT zhiban_account_opening.open_with_document_type($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS state',
            [
              tenant,
              actor,
              command.subjectReference.slice(excelSubjectPrefix.length),
              command.name,
              command.requestedRole,
              hashed?.ok ? verifierMaterial(hashed.value) : null,
              v7(),
              v7(),
              v7(),
              v7(),
              entry.identitySummary?.identityNumberMask ?? entry.validDocument,
              entry.contact.phone,
              entry.contact.email,
            ],
          );
          await security.assertSession(client, handle);
          return result.rows[0];
        });
        rows.push({ ...row, line: index + 2 });
      }
      return { rows, mode: access.mode, revision: access.revision };
    }
    if (input.type === 'CREATE_INSTITUTION_ADMIN') {
      exact(input, ['type', 'login', 'password', 'name']);
      const login = institutionAdminLogin(input.login);
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      requireAcademic(name.length >= 1 && name.length <= 80 && !/[\x00-\x1f\x7f]/.test(name));
      requireAcademic(login && validSecret(input.password, true));
      const password = input.password as string;
      await controlTransaction(this.pool, async (client) => {
        await security.assertSession(client, handle);
        const access = await this.authority(client, tenant, actor, await now(client));
        requireAcademic(access.platform, 'FORBIDDEN');
      });
      const hashed = await observeOperation(() => this.identity.hashInitialPassword(password));
      requireAcademic(hashed.ok || hashed.refusal !== 'PASSWORD_POLICY_REJECTED');
      requireAcademic(hashed.ok, 'UNAVAILABLE');
      return controlTransaction(this.pool, async (client) => {
        await security.assertSession(client, handle);
        const id = v7();
        await client.query(
          'SELECT zhiban_account_opening.create_institution_admin($1,$2,$3,$4,$5,$6,$7,$8)',
          [tenant, actor, login, id, v7(), v7(), v7(), verifierMaterial(hashed.value)],
        );
        await client.query(
          'UPDATE zhiban_account_opening.institution_admin_accounts SET display_name=$1 WHERE tenant_id=$2 AND user_id=$3',
          [name, tenant, id],
        );
        await security.assertSession(client, handle);
        return { login };
      });
    }
    const write = [
      'SUBMIT',
      'APPROVE',
      'APPROVE_BATCH',
      'SET_PERMISSION',
      'WITHDRAW',
      'REISSUE',
      'DELETE_USER',
    ].includes(String(input.type));
    const operation = v7();
    return controlTransaction(this.pool, async (c) => {
      // Writes serialize with permission changes and competing submissions in the same institution.
      if (write)
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
          'account-opening:' + tenant,
        ]);
      await c.query('SELECT user_id FROM zhiban_identity.users WHERE user_id=$1 FOR SHARE', [
        actor,
      ]);
      const at = await now(c);
      const access = await this.authority(c, tenant, actor, at);
      await security.assertSession(c, handle);
      const log = (target: string, action: string, facts: object) =>
        c.query('INSERT INTO zhiban_account_opening.events VALUES($1,$2,$3,$4,$5,$6,$7)', [
          v7(),
          tenant,
          target,
          actor,
          action,
          at,
          JSON.stringify(facts),
        ]);
      const issue = async (id: string, action: 'DIRECT' | 'APPROVE') => {
        const uid = userId(v7()),
          ticket = this.ticket(tenant, id, '2'),
          expiresAt = at + 30 * 60_000;
        await writeUserOnClient(c, User.create(uid, at), null);
        await audit(c, 'USER_CREATED', uid, at, { user: actor }, operation, {});
        const changed = await c.query(
          "UPDATE zhiban_account_opening.requests SET state='READY',user_id=$3,ticket_digest=$4,expires_at=$5,issued_by=$6,revision=revision+1 WHERE tenant_id=$1 AND id=$2 AND state='PENDING' RETURNING login_reference",
          [tenant, id, uid, ticketDigest(ticket), expiresAt, actor],
        );
        requireAcademic(changed.rowCount === 1, 'CONFLICT');
        await log(id, action, { userId: uid, permissionRevision: access.revision });
        return {
          id,
          state: 'READY',
          userId: uid,
          login: changed.rows[0].login_reference,
          ticket,
          expiresAt,
        };
      };

      const lockRequest = async (id: string) => {
        const row = (
          await c.query<OpeningRow & { submitted_by: string }>(
            'SELECT * FROM zhiban_account_opening.requests WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
            [tenant, id],
          )
        ).rows[0];
        requireAcademic(row, 'NOT_FOUND');
        return row;
      };
      const deliver = (row: OpeningRow) => ({
        id: row.id,
        state: 'READY',
        userId: row.user_id,
        login: row.login_reference,
        ticket: this.ticket(tenant, row.id, row.revision),
        expiresAt: Number(row.expires_at),
      });
      const approve = async (id: string, revision: string) => {
        const row = await lockRequest(id);
        if (
          row.issued_by === actor &&
          row.state === 'READY' &&
          BigInt(row.revision) === BigInt(revision) + BigInt(1) &&
          Number(row.expires_at) > at
        ) {
          return deliver(row);
        }
        requireAcademic(row.state === 'PENDING' && row.revision === revision, 'CONFLICT');
        return issue(id, 'APPROVE');
      };

      let result;
      switch (input.type) {
        case 'STATUS': {
          exact(input, ['type']);
          const { rows } = await c.query<{ display_name: string | null; login_name: string }>(
            'SELECT display_name,login_name FROM zhiban_account_opening.institution_admin_accounts WHERE tenant_id=$1 AND user_id=$2',
            [tenant, actor],
          );
          result = {
            ...access,
            name: rows[0]?.display_name || rows[0]?.login_name || null,
            login: rows[0]?.login_name || null,
          };
          break;
        }
        case 'PENDING':
        case 'MINE': {
          exact(input, ['type', 'after']);
          if (input.type === 'PENDING') requireAcademic(access.platform, 'FORBIDDEN');
          const after = input.after === null ? null : academicId(input.after);
          const { rows } = await c.query(
            `SELECT id,login_reference AS "loginName",name,role,state,revision::text,submitted_by AS "submittedBy",user_id AS "userId",issued_by AS "issuedBy"
             FROM zhiban_account_opening.requests WHERE tenant_id=$1 AND ($2::uuid IS NULL OR id<$2)
             AND ($3::boolean AND state='PENDING' OR NOT $3::boolean AND (submitted_by=$4 OR issued_by=$4))
             ORDER BY id DESC LIMIT 51`,
            [tenant, after, input.type === 'PENDING', actor],
          );
          result = { rows: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
          break;
        }
        case 'PLATFORM_MEMBERS': {
          exact(input, ['type', 'query', 'after']);
          requireAcademic(access.platform, 'FORBIDDEN');
          requireAcademic(typeof input.query === 'string' && input.query.length <= 120);
          const after = input.after === null ? null : academicId(input.after);
          result = await this.platformMembers(c, tenant, actor, input.query.trim(), after);
          await security.assertSession(c, handle);
          break;
        }
        case 'DELETE_USER': {
          exact(input, ['type', 'userId']);
          requireAcademic(access.platform, 'FORBIDDEN');
          const id = userId(academicId(input.userId));
          requireAcademic(id !== actor, 'FORBIDDEN');
          const deletion = await c.query<{ deleted: boolean }>(
            'SELECT zhiban_account_opening.delete_institution_admin($1,$2,$3) AS deleted',
            [tenant, actor, id],
          );
          requireAcademic(deletion.rows[0]?.deleted, 'NOT_FOUND');
          await security.assertSession(c, handle);
          result = { deleted: true };
          break;
        }
        case 'PERMISSION': {
          exact(input, ['type', 'memberId']);
          requireAcademic(access.platform, 'FORBIDDEN');
          const member = academicId(input.memberId);
          const row = (
            await c.query(
              'SELECT enabled,revision::text FROM zhiban_account_opening.delegations WHERE tenant_id=$1 AND member_id=$2',
              [tenant, member],
            )
          ).rows[0];
          const grant = (
            await c.query('SELECT zhiban_account_opening.admin_grant($1,$2,$3) AS id', [
              tenant,
              member,
              at,
            ])
          ).rows[0].id;
          requireAcademic(grant || row, 'NOT_FOUND');
          result = {
            ...row,
            eligible: !!grant,
            roleGrantId: grant ?? null,
            enabled:
              !!row?.enabled &&
              !!grant &&
              (
                await c.query(
                  'SELECT 1 FROM zhiban_account_opening.delegations WHERE tenant_id=$1 AND member_id=$2 AND role_grant_id=$3',
                  [tenant, member, grant],
                )
              ).rowCount === 1,
            revision: row?.revision ?? null,
          };
          break;
        }
        case 'SET_PERMISSION': {
          exact(input, ['type', 'memberId', 'enabled', 'revision', 'expectedRoleGrantId']);
          requireAcademic(access.platform, 'FORBIDDEN');
          requireAcademic(typeof input.enabled === 'boolean');
          const member = academicId(input.memberId);
          const expectedRoleGrant = academicId(input.expectedRoleGrantId);
          const expected = input.revision === null ? null : academicRevision(input.revision);
          const row = (
            await c.query(
              'SELECT role_grant_id,enabled,revision::text FROM zhiban_account_opening.delegations WHERE tenant_id=$1 AND member_id=$2 FOR UPDATE',
              [tenant, member],
            )
          ).rows[0];
          requireAcademic((row?.revision ?? null) === expected, 'CONFLICT');
          const grant = (
            await c.query('SELECT zhiban_account_opening.admin_grant($1,$2,$3) AS id', [
              tenant,
              member,
              at,
            ])
          ).rows[0].id;
          requireAcademic(input.enabled ? grant : row, 'NOT_FOUND');
          requireAcademic(grant === expectedRoleGrant, 'CONFLICT');
          const revision = (BigInt(expected ?? 0) + BigInt(1)).toString();
          await c.query(
            'INSERT INTO zhiban_account_opening.delegations VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,member_id) DO UPDATE SET role_grant_id=excluded.role_grant_id,enabled=excluded.enabled,revision=excluded.revision',
            [tenant, member, input.enabled ? grant : row.role_grant_id, input.enabled, revision],
          );
          await log(member, input.enabled ? 'GRANT' : 'REVOKE', {
            revision,
            roleGrantId: input.enabled ? grant : row.role_grant_id,
          });
          result = { enabled: input.enabled, revision, eligible: true, roleGrantId: grant };
          break;
        }
        case 'PREVIEW':
        case 'SUBMIT': {
          const commit = input.type === 'SUBMIT';
          exact(input, ['type', 'rows', ...(commit ? ['mode', 'revision'] : [])]);
          if (commit)
            requireAcademic(
              input.mode === access.mode && input.revision === access.revision,
              'CONFLICT',
            );
          const commands = accountImportRows(input.rows, access.organization);
          const names = commands.map((r) => r.subjectReference.slice(excelSubjectPrefix.length));
          const existing = (
            await c.query<OpeningRow>(
              'SELECT * FROM zhiban_account_opening.requests WHERE tenant_id=$1 AND login_reference=ANY($2::text[])',
              [tenant, names],
            )
          ).rows;
          const prior = new Map(existing.map((r) => [r.login_reference, r]));
          const legacy = await c.query(
            "SELECT 1 FROM zhiban_onboarding.requests WHERE tenant_id=$1 AND lower(regexp_replace(subject_reference,'^EXCEL_LOGIN:',''))=ANY($2::text[]) AND state<>'WITHDRAWN' LIMIT 1",
            [tenant, names],
          );
          requireAcademic(legacy.rowCount === 0, 'CONFLICT');
          const rows = [];
          for (const [i, command] of commands.entries()) {
            const previous = prior.get(names[i]);
            requireAcademic(
              !previous ||
                (previous.name === command.name &&
                  previous.role === command.requestedRole &&
                  previous.state !== 'WITHDRAWN'),
              'CONFLICT',
            );
            if (!commit || previous) {
              const deliverable =
                commit &&
                access.mode === 'DIRECT' &&
                previous &&
                previous.issued_by === actor &&
                previous.state === 'READY' &&
                Number(previous.expires_at) > at;
              rows.push({
                line: i + 2,
                id: previous?.id,
                state: previous?.state ?? 'NEW',
                userId: previous?.user_id,
                login: names[i],
                ...(deliverable
                  ? {
                      ticket: this.ticket(tenant, previous.id, previous.revision),
                      expiresAt: Number(previous.expires_at),
                    }
                  : {}),
              });
              continue;
            }
            const id = v7();
            await c.query(
              "INSERT INTO zhiban_account_opening.requests(tenant_id,id,login_reference,name,role,submitted_by,created_at,state) VALUES($1,$2,$3,$4,$5,$6,$7,'PENDING')",
              [tenant, id, names[i], command.name, command.requestedRole, actor, at],
            );
            const item =
              access.mode === 'DIRECT' ? await issue(id, 'DIRECT') : { id, state: 'PENDING' };
            if (access.mode === 'REQUEST') await log(id, 'REQUEST', {});
            rows.push({ line: i + 2, ...item });
          }
          result = { mode: access.mode, revision: access.revision, rows };
          break;
        }
        case 'APPROVE': {
          exact(input, ['type', 'requestId', 'revision']);
          requireAcademic(access.platform, 'FORBIDDEN');
          result = await approve(academicId(input.requestId), academicRevision(input.revision));
          break;
        }
        case 'APPROVE_BATCH': {
          exact(input, ['type', 'items']);
          requireAcademic(access.platform, 'FORBIDDEN');
          requireAcademic(
            Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 50,
          );
          const items = input.items.map((item: unknown) => {
            exact(item, ['requestId', 'revision']);
            return { id: academicId(item.requestId), revision: academicRevision(item.revision) };
          });
          requireAcademic(new Set(items.map((item) => item.id)).size === items.length);
          const rows = [];
          for (const item of items) rows.push(await approve(item.id, item.revision));
          result = { rows };
          break;
        }
        case 'WITHDRAW':
        case 'REISSUE': {
          exact(input, ['type', 'requestId', 'revision']);
          const id = academicId(input.requestId),
            revision = academicRevision(input.revision);
          const row = await lockRequest(id);
          requireAcademic(row.revision === revision, 'CONFLICT');
          if (input.type === 'WITHDRAW') {
            requireAcademic(access.platform || row.submitted_by === actor, 'FORBIDDEN');
            requireAcademic(row.state === 'PENDING', 'CONFLICT');
            await c.query(
              "UPDATE zhiban_account_opening.requests SET state='WITHDRAWN',revision=revision+1 WHERE id=$1",
              [id],
            );
            await log(id, 'WITHDRAW', {});
            result = { id, state: 'WITHDRAWN' };
          } else {
            requireAcademic(
              access.platform || (access.mode === 'DIRECT' && row.issued_by === actor),
              'FORBIDDEN',
            );
            requireAcademic(row.state === 'READY', 'CONFLICT');
            const next = (BigInt(revision) + BigInt(1)).toString();
            const expiresAt = at + 30 * 60_000;
            const ticket = this.ticket(tenant, id, next);
            await c.query(
              'UPDATE zhiban_account_opening.requests SET revision=$2,ticket_digest=$3,expires_at=$4,issued_by=$5 WHERE id=$1',
              [id, next, ticketDigest(ticket), expiresAt, actor],
            );
            await log(id, 'REISSUE', { revision: next });
            result = {
              id,
              state: 'READY',
              userId: row.user_id,
              login: row.login_reference,
              ticket,
              expiresAt,
            };
          }
          break;
        }
        default:
          requireAcademic(false);
      }
      if (write) {
        const current = await this.authority(c, tenant, actor, await now(c));
        requireAcademic(
          current.mode === access.mode &&
            current.revision === access.revision &&
            current.platform === access.platform,
          'FORBIDDEN',
        );
        await security.assertSession(c, handle);
      }
      return result;
    });
  }
}
