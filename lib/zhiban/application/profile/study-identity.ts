import { createHmac, timingSafeEqual } from 'node:crypto';
import { academicId, requireAcademic, type AcademicActor } from '../../domain/academic/model';
import { studentLinkNumber } from './student-links';

export const STUDY_LEASE_MS = 15 * 60 * 1000;
export function requireStudent(actor: AcademicActor) {
  requireAcademic(
    actor.grants.length > 0 &&
      actor.grants.every(
        (grant) =>
          grant.roleCode === 'STUDENT' && grant.scopeKind === 'SELF' && grant.scopeId === null,
      ),
    'FORBIDDEN',
  );
}
export function studyIdentityInput(input: unknown) {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const body = input as Record<string, unknown>;
  requireAcademic(body.type === 'SWITCH_STUDY_IDENTITY' || body.type === 'READ_STUDY_IDENTITY');
  const isRead = body.type === 'READ_STUDY_IDENTITY';
  const fields = isRead ? ['type', 'target', 'lease', 'after'] : ['type', 'target'];
  requireAcademic(
    Object.keys(body).length === fields.length && fields.every((k) => Object.hasOwn(body, k)),
  );
  requireAcademic(!isRead || typeof body.lease === 'string');
  return {
    target: academicId(body.target),
    lease: isRead ? (body.lease as string) : null,
    after: isRead && body.after !== null ? academicId(body.after) : null,
  };
}
export function studentLinkRevocation(input: unknown) {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const body = input as Record<string, unknown>;
  requireAcademic(Object.keys(body).length === 4 && body.type === 'REVOKE_STUDENT_LINK');
  requireAcademic(
    typeof body.evidenceRef === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}(?![\s\S])/.test(body.evidenceRef),
  );
  const primary = studentLinkNumber(body.primary);
  const target = studentLinkNumber(body.target);
  requireAcademic(primary !== target);
  return { primary, target, evidenceRef: body.evidenceRef };
}

function mac(key: Buffer, actor: AcademicActor, session: string, target: string, expiry: number) {
  return createHmac('sha256', key)
    .update(
      JSON.stringify(['study-read', actor.tenantId, actor.membershipId, session, target, expiry]),
    )
    .digest();
}
export function studyLease(
  key: Buffer,
  actor: AcademicActor,
  session: string,
  target: string,
  supplied: string | null,
) {
  if (supplied === null) {
    const expiry = Math.min(actor.expiresAt, actor.now + STUDY_LEASE_MS);
    return `${expiry}.${mac(key, actor, session, target, expiry).toString('hex')}`;
  }
  requireAcademic(/^[1-9][0-9]{0,15}\.[0-9a-f]{64}(?![\s\S])/.test(supplied), 'FORBIDDEN');
  const [time, signature] = supplied.split('.');
  const expiry = Number(time);
  requireAcademic(
    Number.isSafeInteger(expiry) &&
      actor.now < expiry &&
      timingSafeEqual(mac(key, actor, session, target, expiry), Buffer.from(signature, 'hex')),
    'FORBIDDEN',
  );
  return supplied;
}
