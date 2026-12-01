import type { ManagementService } from '@/lib/zhiban/application/management/service';
import type { AcademicService } from '@/lib/zhiban/application/academic/service';
import { AcademicError, academicId } from '@/lib/zhiban/domain/academic/model';
import type { IdentityAuthentication } from '@/lib/zhiban/infrastructure/identity/composition/authentication';
import { academicSessionAuthentication } from '../academic/session-authentication';
import { observeOperation } from '@/lib/zhiban/infrastructure/identity/composition/refusals';
import {
  body,
  query,
  cookie,
  headers,
  ProtocolRefusal,
  response,
  failure,
  requestId,
} from '@/lib/zhiban/infrastructure/identity/http/protocol';

export function createManagementHttp(
  service: AcademicService,
  pages: ManagementService,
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
          /^\/api\/zhiban\/management\/([^/]+)\/(offerings|enrollments|courses|terms|classes|assignments|class-members|teachers|owner-candidates|history|class-gradebook\.csv|commands)$/.exec(
            url.pathname,
          );
      if (!match) return failure(id, 404, 'NOT_FOUND');
      const kind = match[2];
      if (request.method !== (kind === 'commands' ? 'POST' : 'GET'))
        return failure(id, 405, 'METHOD_NOT_ALLOWED');
      const isExport = kind === 'class-gradebook.csv';
      const filters = query(
        request,
        kind === 'commands'
          ? []
          : isExport
            ? ['classes', 'term', 'course', 'report', 'passingScore']
            : [
                'q',
                'state',
                'limit',
                'cursor',
                ...(kind === 'offerings'
                  ? ['source']
                  : kind === 'classes'
                    ? ['admission', 'center', 'branch', 'college', 'major']
                    : kind === 'enrollments'
                      ? ['offering', 'member', 'admission', 'studentType', 'major']
                      : kind === 'assignments'
                        ? ['offering', 'member']
                        : kind === 'class-members'
                          ? ['classId', 'member']
                          : kind === 'teachers'
                            ? ['offering', 'classId', 'employeeNo', 'teacherName', 'localSchool']
                            : kind === 'owner-candidates'
                              ? ['purpose', 'courseId', 'employeeNo', 'teacherName', 'localSchool']
                              : kind === 'history'
                                ? ['event', 'from', 'through', 'timeZone']
                                : []),
              ],
        // 50 class UUIDs with encoded separators, plus the optional report and filters.
        isExport ? 2200 : undefined,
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
      if (isExport) {
        const file = await pages.exportClassGradebook(context, filters);
        if (file === null)
          return new Response(null, {
            status: 204,
            headers: { 'Cache-Control': 'no-store', 'X-Request-Id': id },
          });
        return new Response(file.csv, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${file.filename}"`,
            'Cache-Control': 'no-store',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'X-Content-Type-Options': 'nosniff',
            'X-Request-Id': id,
          },
        });
      }
      if (
        kind === 'offerings' ||
        kind === 'enrollments' ||
        kind === 'courses' ||
        kind === 'terms' ||
        kind === 'classes' ||
        kind === 'assignments' ||
        kind === 'class-members' ||
        kind === 'teachers' ||
        kind === 'owner-candidates' ||
        kind === 'history'
      )
        return response(id, 200, await pages.read(context, kind, filters));
      if (request.headers.get('content-type') !== 'application/json')
        return failure(id, 415, 'UNSUPPORTED_MEDIA_TYPE');
      const csrf = request.headers.get('x-zhiban-csrf');
      if (!csrf || !/^[A-Za-z0-9_-]{43}$/.test(csrf)) return failure(id, 403, 'FORBIDDEN');
      try {
        await security.assertUnsafe(handle, allowedOrigin, csrf);
      } catch {
        return failure(id, 403, 'FORBIDDEN');
      }
      return response(
        id,
        200,
        await service.acknowledge(
          context,
          await body(request, 4096, 3000),
          request.headers.get('x-zhiban-command') ?? '',
        ),
      );
    } catch (error) {
      if (error instanceof ProtocolRefusal) return failure(id, error.status, 'INVALID_REQUEST');
      if (error instanceof AcademicError) {
        const status =
          error.code === 'INVALID_INPUT'
            ? 400
            : error.code === 'EXPORT_LIMIT'
              ? 413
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
