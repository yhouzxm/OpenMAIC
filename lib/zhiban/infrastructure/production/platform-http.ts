import { v7 } from 'uuid';
/** Platform landing/commands use the existing live session and frozen control authorization. */
import type { Pool } from 'pg';
import { repositoryRevision } from '@/lib/zhiban/application/identity/ports/repository-types';
import { tenantId } from '@/lib/zhiban/domain/identity';
import type { createIdentityComposition } from '../identity/composition/root';
import { observedTransport } from '../identity/composition/admission';
import { run, now, type Client } from '../identity/composition/support';
import {
  headers,
  cookie,
  body,
  record,
  requestId,
  response,
  failure,
  ProtocolRefusal,
  text,
} from '../identity/http/protocol';
export function platformHttp(
  identity: Awaited<ReturnType<typeof createIdentityComposition>>,
  pool: Pool,
  origin: string,
) {
  return async (request: Request) => {
    const id = requestId(),
      u = new URL(request.url),
      unsafe = request.method !== 'GET';
    try {
      headers(request, origin, unsafe);
      const listTenants = request.method === 'GET' && u.pathname === '/api/zhiban/platform/tenants';
      if (u.search && !listTenants) return failure(id, 400, 'INVALID_REQUEST');
      const handle = await identity.security.authenticate(cookie(request, origin));
      if (!handle) return failure(id, 401, 'UNAUTHENTICATED');
      const security = await identity.security.membershipSecurity();
      const readAsAdmin = <T>(work: (c: Client) => Promise<T>) =>
        run(pool, async (c) => {
          await security.assertSession(c, handle);
          const at = await now(c);
          const rows = await c.query(
            'SELECT grant_id FROM zhiban_identity.system_admin_grants WHERE user_id=$1 AND revoked_at IS NULL AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>$2) FOR SHARE',
            [security.actor(handle), at.toString()],
          );
          await security.assertSession(c, handle);
          if (!rows.rowCount) throw new ProtocolRefusal(403);
          return work(c);
        });
      if (listTenants) {
        if (
          [...u.searchParams.keys()].some((key) => !['q', 'after'].includes(key)) ||
          u.searchParams.getAll('q').length > 1 ||
          u.searchParams.getAll('after').length > 1
        )
          return failure(id, 400, 'INVALID_REQUEST');
        const query = (u.searchParams.get('q') ?? '').trim();
        const after = u.searchParams.get('after');
        if (query.length > 120 || (after !== null && !isTenantId(after)))
          return failure(id, 400, 'INVALID_REQUEST');
        return await readAsAdmin(async (c) => {
          const { rows } = await c.query<{ id: string }>(
            `SELECT tenant_id AS id,code,display_name AS name,status,repository_revision::text AS revision
             FROM zhiban_identity.tenants
             WHERE status<>'ARCHIVED' AND ($1::uuid IS NULL OR tenant_id>$1) AND
               ($2::text='' OR strpos(lower(display_name),lower($2::text))>0
                 OR strpos(code COLLATE "default",lower($2::text))>0)
             ORDER BY tenant_id LIMIT 21`,
            [after, query],
          );
          return response(id, 200, {
            rows: rows.slice(0, 20),
            next: rows.length > 20 ? rows[19].id : null,
          });
        });
      }
      await readAsAdmin(async () => {});
      if (request.method === 'GET' && u.pathname === '/api/zhiban/platform/account-tenants') {
        const rows = await run(pool, async (c) => {
          const at = await now(c);
          const grants = await c.query(
            'SELECT grant_id FROM zhiban_identity.system_admin_grants WHERE user_id=$1 AND revoked_at IS NULL AND valid_from<=$2 AND (valid_until IS NULL OR valid_until>$2) FOR SHARE',
            [security.actor(handle), at],
          );
          if (!grants.rowCount) return null;
          await security.assertSession(c, handle);
          return (
            await c.query(
              "SELECT tenant_id AS id,display_name AS name FROM zhiban_identity.tenants WHERE status='ACTIVE' ORDER BY display_name,tenant_id",
            )
          ).rows;
        });
        return rows ? response(id, 200, { rows }) : failure(id, 403, 'FORBIDDEN');
      }
      if (request.method === 'GET' && u.pathname === '/api/zhiban/platform')
        return response(id, 200, {
          userId: security.actor(handle),
          platformAdmin: true,
          organizationLifecycleEnabled: await readAsAdmin(
            async (c) =>
              (
                await c.query<{ ready: boolean }>(
                  "SELECT to_regprocedure('zhiban_account_opening.direct_tenant_lifecycle(uuid,text,uuid,bigint,text,text,uuid)') IS NOT NULL AS ready",
                )
              ).rows[0].ready,
          ),
          controlCommandsEnabled: identity.control !== null,
        });
      if (request.method !== 'POST') return failure(id, 405, 'METHOD_NOT_ALLOWED');
      await identity.security.assertUnsafe(
        handle,
        request.headers.get('origin'),
        request.headers.get('x-zhiban-csrf'),
      );
      if (u.pathname === '/api/zhiban/platform/tenants/rename') {
        const input = record(await body(request, 4096, 3000), ['tenantId', 'revision', 'name']);
        const selection = tenantSelection(input.tenantId, input.revision);
        const name = tenantName(input.name);
        const outcome = await run(pool, async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT zhiban_account_opening.rename_tenant($1,$2,$3,$4,$5) AS status',
            [selection.tenantId, security.actor(handle), selection.revision, name, id],
          );
          await security.assertSession(c, handle);
          return rows[0].status;
        });
        if (outcome === 'NOT_FOUND') return failure(id, 404, 'NOT_FOUND');
        if (outcome === 'CONFLICT') return failure(id, 409, 'CONFLICT');
        return response(id, 200, { status: outcome });
      }
      if (u.pathname === '/api/zhiban/platform/tenants/lifecycle') {
        const input = record(await body(request, 4096, 3000), [
          'action',
          'tenantId',
          'revision',
          'code',
          'name',
        ]);
        const action = input.action;
        if (
          action !== 'TENANT_CREATE' &&
          action !== 'TENANT_DISABLE' &&
          action !== 'TENANT_RESTORE' &&
          action !== 'TENANT_ARCHIVE'
        )
          return failure(id, 400, 'INVALID_REQUEST');
        const creating = action === 'TENANT_CREATE';
        if (
          creating
            ? input.tenantId !== null || input.revision !== null
            : input.code !== null || input.name !== null
        )
          return failure(id, 400, 'INVALID_REQUEST');
        const selection = creating
          ? { tenantId: null, revision: null }
          : tenantSelection(input.tenantId, input.revision);
        const code = creating ? text(input.code, /^[0-9]{1,7}$(?![\s\S])/) : null;
        const name = creating ? tenantName(input.name) : null;
        const target = selection.tenantId ?? v7();
        const outcome = await run(pool, async (c) => {
          const { rows } = await c.query<{ status: string }>(
            'SELECT zhiban_account_opening.direct_tenant_lifecycle($1,$2,$3,$4,$5,$6,$7) AS status',
            [security.actor(handle), action, target, selection.revision, code, name, id],
          );
          await security.assertSession(c, handle);
          return rows[0].status;
        });
        if (outcome === 'NOT_FOUND') return failure(id, 404, 'NOT_FOUND');
        if (outcome === 'CONFLICT') return failure(id, 409, 'CONFLICT');
        if (outcome === 'DUPLICATE_CODE') return failure(id, 409, 'DUPLICATE_CODE');
        if (outcome === 'RESTORE_NOT_ALLOWED') return failure(id, 409, 'RESTORE_NOT_ALLOWED');
        return response(id, 200, { status: outcome, tenantId: target });
      }
      if (!identity.control) return failure(id, 503, 'CONTROL_APPROVAL_NOT_CONFIGURED');
      const transport = observedTransport(request.headers.get('x-zhiban-client-ip') ?? '');
      if (u.pathname === '/api/zhiban/platform/approvals/register') {
        const b = record(await body(request, 8192, 3000), ['approvalRef', 'password']);
        if (
          typeof b.approvalRef !== 'string' ||
          typeof b.password !== 'string' ||
          b.password.length > 1024
        )
          return failure(id, 400, 'INVALID_REQUEST');
        return response(
          id,
          200,
          await identity.control.registerApproval(handle, b.approvalRef, b.password, transport, id),
        );
      }
      if (u.pathname === '/api/zhiban/platform/commands/execute') {
        const b = record(await body(request, 8192, 3000), ['command', 'password']);
        if (typeof b.password !== 'string' || b.password.length > 1024)
          return failure(id, 400, 'INVALID_REQUEST');
        return response(
          id,
          200,
          await identity.control.execute(
            handle,
            b.command as Parameters<NonNullable<typeof identity.control>['execute']>[1],
            b.password,
            transport,
          ),
        );
      }
      return failure(id, 404, 'NOT_FOUND');
    } catch (e) {
      return failure(id, e instanceof ProtocolRefusal ? e.status : 403, 'REQUEST_REJECTED');
    }
  };
}

function isTenantId(value: string) {
  try {
    tenantId(value);
    return true;
  } catch {
    return false;
  }
}
function tenantSelection(id: unknown, revision: unknown) {
  if (typeof id !== 'string' || !isTenantId(id) || typeof revision !== 'string')
    throw new ProtocolRefusal(400);
  try {
    return { tenantId: id, revision: repositoryRevision(revision) };
  } catch {
    throw new ProtocolRefusal(400);
  }
}
function tenantName(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    !value ||
    Buffer.byteLength(value) > 256 ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new ProtocolRefusal(400);
  return value;
}
