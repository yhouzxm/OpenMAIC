import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  academicAdmin,
  academicId,
  requireAcademic as check,
  type AcademicActor,
} from '../../../domain/academic/model';
import { LearningPgTransaction } from '../../learning/postgres/transaction';

function pointer(value: unknown) {
  check(
    typeof value === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[47][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value),
  );
  return value.toLowerCase();
}
// Private pointers can only be joined to a freshly authorized domain response.
// Never accept titles, URLs or arbitrary text and never use these as completion evidence.
export async function study(c: PoolClient, a: AcademicActor, input: unknown) {
  check(input && typeof input === 'object' && !Array.isArray(input));
  const x = input as Record<string, unknown>;
  const exact = (...keys: string[]) =>
    check(Object.keys(x).sort().join(',') === ['action', 'offering', ...keys].sort().join(','));
  const offering = academicId(x.offering);
  check(!academicAdmin(a), 'FORBIDDEN');
  const v = await new LearningPgTransaction(c).access(a, offering);
  check(v.offering.status === 'OPEN', 'FORBIDDEN');
  const student = v.mode === 'STUDENT',
    owner = a.membershipId;
  const args = [a.tenantId, offering, student ? owner : null, a.now];
  const scope = `e.tenant_id=$1 AND e.offering_id=$2 AND ($3::uuid IS NULL OR e.membership_id=$3) AND e.status='ACTIVE' AND e.valid_until IS NULL AND e.valid_from<=$4`;
  const join = `JOIN zhiban_academic.enrollments e ON e.tenant_id=m.tenant_id AND e.offering_id=m.offering_id AND e.id=m.enrollment_id AND e.valid_from=m.enrolled_at AND e.membership_id=m.membership_id`;
  if (x.action === 'MARKERS' || x.action === 'MARK') {
    check(student, 'FORBIDDEN');
    if (x.action === 'MARKERS') {
      exact();
      return {
        markers: (
          await c.query(
            `SELECT kind,target,version,position,step,starts_at,minutes,m.revision FROM zhiban_learner.study_marker m ${join} WHERE ${scope}`,
            args,
          )
        ).rows,
      };
    }
    exact('kind', 'target', 'version', 'revision', 'position', 'step', 'startsAt', 'minutes');
    const { kind, version, position, step, minutes, startsAt } = x;
    check(
      typeof kind === 'string' &&
        ['READ', 'outline', 'classrooms', 'pbl', 'flow', 'remediation', 'ACTIVITY'].includes(kind),
    );
    check(typeof version === 'string' && /^[a-zA-Z0-9_.:-]{1,110}$/.test(version));
    check(
      kind === 'READ'
        ? Number.isInteger(position) && Number(position) > 0 && Number(position) <= 100000
        : position === null,
    );
    check(
      step === null ||
        (typeof step === 'string' && ['PREPARE', 'READ', 'TRY', 'CHECK', 'DONE'].includes(step)),
    );
    check(
      startsAt === null
        ? minutes === null
        : kind !== 'READ' &&
            kind !== 'ACTIVITY' &&
            Number.isSafeInteger(startsAt) &&
            Number(startsAt) % 60000 === 0 &&
            Number(startsAt) >= a.now - 86400000 &&
            Number(startsAt) < a.now + 366 * 86400000 &&
            Number.isInteger(minutes) &&
            Number(minutes) > 0 &&
            Number(minutes) <= 720,
    );
    const revision = randomUUID();
    const target = pointer(x.target);
    if (x.revision === null) {
      const saved = await c.query(
        `INSERT INTO zhiban_learner.study_marker AS m(tenant_id,offering_id,membership_id,enrollment_id,enrolled_at,kind,target,version,revision,position,step,starts_at,minutes)
 SELECT e.tenant_id,e.offering_id,e.membership_id,e.id,e.valid_from,$5,$6,$7,$8,$9,$10,$11,$12 FROM zhiban_academic.enrollments e WHERE ${scope}
 ON CONFLICT DO NOTHING RETURNING revision`,
        [...args, kind, target, version, revision, position, step, startsAt, minutes],
      );
      check(saved.rowCount === 1, 'CONFLICT');
    }
    if (x.revision !== null) {
      const changed = await c.query(
        `UPDATE zhiban_learner.study_marker m SET version=$7,revision=$8,position=$9,step=$10,starts_at=$11,minutes=$12 FROM zhiban_academic.enrollments e WHERE ${scope} AND m.tenant_id=e.tenant_id AND m.enrollment_id=e.id AND m.enrolled_at=e.valid_from AND m.membership_id=e.membership_id AND m.kind=$5 AND m.target=$6 AND m.revision=$13`,
        [
          ...args,
          kind,
          target,
          version,
          revision,
          position,
          step,
          startsAt,
          minutes,
          pointer(x.revision),
        ],
      );
      check(changed.rowCount === 1, 'CONFLICT');
    }
    return { revision };
  }
  const source = `FROM zhiban_learner.entry_feedback m ${join} WHERE ${scope}`;
  if (x.action === 'REPORTS') {
    exact();
    return {
      mode: v.mode,
      events: (
        await c.query(
          `SELECT m.id,m.seq,m.category,m.event,m.at_ms ${source} ORDER BY m.at_ms DESC,m.seq DESC`,
          args,
        )
      ).rows,
    };
  }
  check(x.action === 'REPORT');
  exact('category', 'id', 'seq', 'event');
  const id = pointer(x.id),
    { category, event, seq } = x;
  check(
    typeof category === 'string' &&
      ['FIND', 'DRAFT', 'RETURN', 'ACCESS', 'EXTENSION', 'MAKEUP', 'ALTERNATIVE'].includes(
        category,
      ),
  );
  check(typeof event === 'string' && Number.isSafeInteger(seq) && Number(seq) >= 0);
  const prior = (
    await c.query(`SELECT m.* ${source} AND m.id=$5 ORDER BY m.seq DESC LIMIT 1 FOR SHARE OF e`, [
      ...args,
      id,
    ])
  ).rows[0];
  if (seq === 0) check(student && event === 'REQUEST', 'FORBIDDEN');
  else {
    check(prior && prior.category === category, 'FORBIDDEN');
    check(prior.seq === seq, 'CONFLICT');
    const waiting = ['REQUEST', 'REOPEN'].includes(prior.event);
    check(
      !['CLOSED', 'WITHDRAW'].includes(prior.event) &&
        (student
          ? waiting
            ? event === 'WITHDRAW'
            : ['CLOSED', 'REOPEN'].includes(event)
          : waiting &&
            (['EXTENSION', 'MAKEUP', 'ALTERNATIVE'].includes(category)
              ? event === 'REFER'
              : ['LOCATE', 'RESUME', 'RETRY', 'CONTACT'].includes(event))),
      'FORBIDDEN',
    );
  }
  const result = await c.query(
    `INSERT INTO zhiban_learner.entry_feedback(tenant_id,offering_id,membership_id,enrollment_id,enrolled_at,category,id,seq,event,actor,at_ms)
 SELECT e.tenant_id,e.offering_id,e.membership_id,e.id,e.valid_from,$5,$6,$7,$8,$9,$10 FROM zhiban_academic.enrollments e WHERE ${scope} AND e.id=$11 ON CONFLICT DO NOTHING`,
    [
      ...args,
      category,
      id,
      Number(seq) + 1,
      event,
      owner,
      a.now,
      prior?.enrollment_id ?? v.enrollmentId,
    ],
  );
  check(result.rowCount === 1, 'CONFLICT');
  return { id, seq: Number(seq) + 1 };
}
