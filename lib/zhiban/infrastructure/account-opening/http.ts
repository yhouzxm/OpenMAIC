import { AcademicError, academicId, requireAcademic } from '@/lib/zhiban/domain/academic/model';
import type { IdentityAuthentication } from '../identity/composition/authentication';
import { observeOperation } from '../identity/composition/refusals';
import {
  body,
  cookie,
  failure,
  headers,
  ProtocolRefusal,
  requestId,
  response,
} from '../identity/http/protocol';
import type { AccountOpening } from './service';

export function accountOpeningHttp(
  service: AccountOpening | null,
  identity: IdentityAuthentication,
  origin: string,
) {
  let active = 0;
  return async (request: Request) => {
    const id = requestId();
    if (active >= 4) return failure(id, 503, 'UNAVAILABLE');
    active++;
    try {
      const url = new URL(request.url),
        get = request.method === 'GET';
      headers(request, origin, !get);
      const match = /^\/api\/zhiban\/account-opening\/([^/]+)$/.exec(url.pathname);
      if (!match) return failure(id, 404, 'NOT_FOUND');
      if (!get && request.method !== 'POST') return failure(id, 405, 'METHOD_NOT_ALLOWED');
      requireAcademic(!url.search);
      if (!service) return failure(id, 503, 'UNAVAILABLE');
      const tenant = academicId(match[1]);
      const handle = await identity.authenticate(cookie(request, origin));
      if (!handle) return failure(id, 401, 'UNAUTHENTICATED');
      if (!get) {
        const admission = await observeOperation(() =>
          identity.assertUnsafe(
            handle,
            request.headers.get('origin'),
            request.headers.get('x-zhiban-csrf'),
          ),
        );
        if (!admission.ok) {
          if (admission.refusal === 'SESSION_REJECTED') return failure(id, 401, 'UNAUTHENTICATED');
          if (admission.refusal === 'POLICY_DENIED') return failure(id, 403, 'FORBIDDEN');
          return failure(id, 503, 'UNAVAILABLE');
        }
      }
      const value = get ? { type: 'STATUS' } : await body(request, 32768, 3000);
      requireAcademic(value && typeof value === 'object' && !Array.isArray(value));
      return response(
        id,
        200,
        await service.execute(handle, tenant, value as Record<string, unknown>),
      );
    } catch (error) {
      if (error instanceof ProtocolRefusal) return failure(id, error.status, 'INVALID_REQUEST');
      if (error instanceof AcademicError) {
        const codes: Partial<Record<AcademicError['code'], number>> = {
          INVALID_INPUT: 400,
          FORBIDDEN: 403,
          NOT_FOUND: 404,
          CONFLICT: 409,
        };
        const status = codes[error.code] ?? 503;
        return failure(id, status, error.code);
      }
      const code = (error as { code?: string }).code;
      return code === '23505' ||
        code === '23503' ||
        code === 'CONFLICT' ||
        code === 'RETRYABLE_PERSISTENCE_FAILURE'
        ? failure(id, 409, 'CONFLICT')
        : code === 'INTEGRITY_FAILURE' || code === '42501'
          ? failure(id, 403, 'FORBIDDEN')
          : failure(id, 503, 'UNAVAILABLE');
    } finally {
      active--;
    }
  };
}
