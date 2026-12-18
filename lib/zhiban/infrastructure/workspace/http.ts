import type { WorkspaceService } from '@/lib/zhiban/application/workspace/service';
import { AcademicError, academicId } from '@/lib/zhiban/domain/academic/model';
import type { IdentityAuthentication } from '@/lib/zhiban/infrastructure/identity/composition/authentication';
import { academicSessionAuthentication } from '../academic/session-authentication';
import { observeOperation } from '@/lib/zhiban/infrastructure/identity/composition/refusals';
import {
  query,
  body,
  cookie,
  headers,
  ProtocolRefusal,
  response,
  failure,
  requestId,
} from '@/lib/zhiban/infrastructure/identity/http/protocol';

export function createWorkspaceHttp(
  service: WorkspaceService,
  security: IdentityAuthentication,
  allowedOrigin: string,
  observe: (code: string) => void = () => {},
) {
  let active = 0;
  const authenticate = academicSessionAuthentication(
    (token) => security.authenticate(token),
    observe,
  );
  return async (request: Request) => {
    const id = requestId();
    if (active >= 8) return failure(id, 503, 'SERVICE_UNAVAILABLE');
    active++;
    try {
      headers(request, allowedOrigin, request.method === 'POST');
      const url = new URL(request.url),
        match =
          /^\/api\/zhiban\/workspace\/([^/]+)\/(courses|roster|teachers|tasks|work|reviews|study|plan|suggest|support|inbox|requests|templates|assets|advising)$/.exec(
            url.pathname,
          );
      if (!match) return failure(id, 404, 'NOT_FOUND');
      const readStudy = match[2] === 'study' && request.method === 'GET';
      const write =
        !readStudy &&
        ['study', 'plan', 'suggest', 'support', 'assets', 'advising'].includes(match[2]);
      if (request.method !== (write ? 'POST' : 'GET'))
        return failure(id, 405, 'METHOD_NOT_ALLOWED');
      const filters = query(
        request,
        write
          ? []
          : readStudy
            ? ['offering', 'action']
            : ['reviews', 'inbox', 'requests'].includes(match[2])
              ? ['q', 'cursor', 'limit']
              : ['work', 'tasks'].includes(match[2])
                ? ['limit', 'cursor']
                : ['q', 'limit', 'cursor', ...(match[2] === 'courses' ? ['state'] : ['offering'])],
      );
      const tenant = academicId(match[1]);
      const token = cookie(request);
      const verified =
        token === null
          ? { ok: true as const, value: null }
          : await observeOperation(() => authenticate(token));
      if (!verified.ok)
        return failure(
          id,
          verified.refusal === 'SESSION_REJECTED' ? 401 : 503,
          verified.refusal === 'SESSION_REJECTED' ? 'UNAUTHENTICATED' : 'SERVICE_UNAVAILABLE',
        );
      const handle = verified.value;
      if (handle === null) return failure(id, 401, 'UNAUTHENTICATED');
      let space = null;
      let cursor = null;
      do {
        const page = await security.spaces(handle, cursor, 50);
        space = page.find((row) => row.tenantId === tenant) ?? space;
        cursor = page.length === 50 ? page.at(-1)!.membershipId : null;
      } while (!space && cursor);
      if (!space) return failure(id, 403, 'FORBIDDEN');
      const context = { handle, tenantId: tenant, actorMembershipId: space.membershipId };
      if (readStudy) {
        if (filters.action !== 'MARKERS' && filters.action !== 'REPORTS')
          return failure(id, 400, 'INVALID_REQUEST');
        return response(
          id,
          200,
          await service.study(context, { action: filters.action, offering: filters.offering }),
        );
      }
      if (write) {
        const csrf = request.headers.get('x-zhiban-csrf');
        if (!csrf || !/^[A-Za-z0-9_-]{43}$/.test(csrf)) return failure(id, 403, 'FORBIDDEN');
        try {
          await security.assertUnsafe(handle, allowedOrigin, csrf);
        } catch {
          return failure(id, 403, 'FORBIDDEN');
        }
        const payload = await body(request, 8192, 3000);
        return response(
          id,
          200,
          match[2] === 'advising'
            ? await service.advising(context, payload)
            : match[2] === 'study'
              ? await service.study(context, payload)
              : match[2] === 'assets'
                ? await service.assets(context, payload)
                : match[2] === 'support'
                  ? await service.support(context, payload)
                  : match[2] === 'plan'
                    ? await service.arrange(context, payload)
                    : await service.suggest(context, payload),
        );
      }
      return response(
        id,
        200,
        await service.read(
          context,
          match[2] as
            | 'courses'
            | 'roster'
            | 'teachers'
            | 'tasks'
            | 'work'
            | 'reviews'
            | 'inbox'
            | 'requests'
            | 'templates',
          filters,
        ),
      );
    } catch (error) {
      if (error instanceof ProtocolRefusal) return failure(id, error.status, 'INVALID_REQUEST');
      if (error instanceof AcademicError) {
        const status =
          error.code === 'INVALID_INPUT'
            ? 400
            : error.code === 'FORBIDDEN' || error.code === 'INACTIVE_MEMBER'
              ? 403
              : error.code === 'NOT_FOUND'
                ? 404
                : error.code === 'UNAVAILABLE'
                  ? 503
                  : 409;
        return failure(id, status, error.code);
      }
      const code = (error as { code?: string }).code;
      observe(typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code) ? code : 'UNKNOWN');
      return failure(id, 503, 'SERVICE_UNAVAILABLE');
    } finally {
      active--;
    }
  };
}
