import type { IdentityAuthentication } from '../composition/authentication';
import { password } from '../http/dto';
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
  text,
} from '../http/protocol';
import { mainlandMobile, type SmsRecovery } from './service';
import { isIP } from 'node:net';

const prefix = '/api/zhiban/sms-recovery/';
const challengeId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const code = /^[0-9]{6}$/;
export function smsRecoveryHttp(
  service: SmsRecovery | null,
  identity: IdentityAuthentication,
  origin: string,
) {
  if (new URL(origin).protocol !== 'https:') service = null;
  return async (request: Request, ip: string) => {
    const id = requestId();
    try {
      const url = new URL(request.url);
      const action = url.pathname.slice(prefix.length);
      if (url.search || url.origin !== origin || !url.pathname.startsWith(prefix)) invalid();
      if (action === 'status' && request.method === 'GET') {
        headers(request, origin, false);
        return response(id, 200, { enabled: service !== null });
      }
      if (!service) return failure(id, 404, 'NOT_FOUND');
      if (action === 'binding' && request.method === 'GET') {
        headers(request, origin, false);
        const handle = await identity.authenticate(cookie(request, origin));
        if (!handle) return failure(id, 401, 'UNAUTHENTICATED');
        return response(id, 200, { verified: await service.bindingStatus(handle) });
      }
      if (request.method !== 'POST') return failure(id, 405, 'METHOD_NOT_ALLOWED');
      headers(request, origin, true);
      if (!isIP(ip)) return failure(id, 503, 'UNAVAILABLE');

      if (action === 'reset-start') {
        const input = record(await body(request, 4096, 3000), ['account', 'phone']);
        const phone = mainlandMobile(input.phone);
        if (!phone) invalid();
        const challenge = await service.beginReset(input.account, phone, ip);
        return response(id, 202, { challenge });
      }
      if (action === 'reset-finish') {
        const input = record(await body(request, 4096, 3000), ['challenge', 'code', 'password']);
        if (
          !(await service.reset(
            text(input.challenge, challengeId),
            text(input.code, code),
            password(input.password, true),
            id,
          ))
        )
          return failure(id, 400, 'INVALID_PROOF');
        return response(id, 204);
      }
      if (action !== 'bind-start' && action !== 'bind-finish') return failure(id, 404, 'NOT_FOUND');
      const handle = await identity.authenticate(cookie(request, origin));
      if (!handle) return failure(id, 401, 'UNAUTHENTICATED');
      await identity.assertUnsafe(
        handle,
        request.headers.get('origin'),
        request.headers.get('x-zhiban-csrf'),
      );
      if (action === 'bind-start') {
        const input = record(await body(request, 4096, 3000), ['phone', 'password']);
        const phone = mainlandMobile(input.phone);
        if (!phone) invalid();
        const challenge = await service.beginBinding(handle, phone, password(input.password), ip);
        return challenge ? response(id, 202, { challenge }) : failure(id, 400, 'INVALID_PROOF');
      }
      const input = record(await body(request, 4096, 3000), ['challenge', 'code']);
      if (
        !(await service.confirmBinding(
          handle,
          text(input.challenge, challengeId),
          text(input.code, code),
        ))
      )
        return failure(id, 400, 'INVALID_PROOF');
      return response(id, 204);
    } catch (error) {
      const status = error instanceof ProtocolRefusal ? error.status : 400;
      return failure(id, status, 'REQUEST_REJECTED');
    }
  };
}
