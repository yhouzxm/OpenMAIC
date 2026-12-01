import { isIP } from 'node:net';
import type { IdentityAuthentication } from '../composition/authentication';
import { observedTransport } from '../composition/admission';
import { observeOperation } from '../composition/refusals';
import { password, revision, uuid } from '../http/dto';
import {
  body,
  cookie,
  failure,
  headers,
  invalid,
  ProtocolRefusal,
  record,
  requestId,
  response,
} from '../http/protocol';

export function adminPasswordHttp(identity: IdentityAuthentication, origin: string, ready = true) {
  let active = 0;
  return async (request: Request, ip: string) => {
    const id = requestId();
    if (active >= 4) return failure(id, 503, 'UNAVAILABLE');
    active++;
    try {
      const url = new URL(request.url),
        get = request.method === 'GET';
      if (!get && request.method !== 'POST') return failure(id, 405, 'METHOD_NOT_ALLOWED');
      headers(request, origin, !get);
      const path = /^\/api\/zhiban\/admin-password\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (!path || url.search || url.origin !== origin) invalid();
      const tenant = uuid(path[1]),
        member = uuid(path[2]);
      if (!ready) return failure(id, 503, 'UNAVAILABLE');
      const input = get ? null : record(await body(request, 4096, 3000), ['revision', 'password']);
      const expected = input ? revision(input.revision) : null,
        secret = input ? password(input.password, true) : null;
      const result = await observeOperation(async () => {
        const handle = await identity.authenticate(cookie(request, origin));
        if (!handle) return failure(id, 401, 'UNAUTHENTICATED');
        if (get)
          return response(id, 200, await identity.adminPasswordTarget(handle, tenant, member));
        await identity.assertUnsafe(
          handle,
          request.headers.get('origin'),
          request.headers.get('x-zhiban-csrf'),
        );
        if (!isIP(ip)) return failure(id, 503, 'UNAVAILABLE');
        if (expected === null || secret === null) invalid();
        return response(
          id,
          200,
          await identity.resetMemberPassword(
            handle,
            tenant,
            member,
            expected,
            secret,
            observedTransport(ip),
            id,
          ),
        );
      });
      if (result.ok) return result.value;
      const status =
        result.refusal === 'SESSION_REJECTED'
          ? 401
          : result.refusal === 'POLICY_DENIED' || result.refusal === 'TARGET_HIDDEN'
            ? 403
            : result.refusal === 'REQUEST_STALE'
              ? 409
              : result.refusal === 'PASSWORD_POLICY_REJECTED'
                ? 400
                : 503;
      return failure(
        id,
        status,
        status === 409
          ? 'STALE_CREDENTIAL'
          : status === 400
            ? 'PASSWORD_POLICY'
            : status === 403
              ? 'FORBIDDEN'
              : status === 401
                ? 'UNAUTHENTICATED'
                : 'UNAVAILABLE',
      );
    } catch (error) {
      return failure(id, error instanceof ProtocolRefusal ? error.status : 503, 'REQUEST_REJECTED');
    } finally {
      active--;
    }
  };
}
