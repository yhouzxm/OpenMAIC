import { createHash } from 'node:crypto';
import { v7 } from 'uuid';
import type { PoolClient } from 'pg';
import { requireAcademic } from '@/lib/zhiban/domain/academic/model';
import {
  availability,
  localDay,
  readings,
  nextStep,
  windowMs,
  type Moment,
  type Sample,
  type Stage,
} from '@/lib/zhiban/domain/pbl/moments';

// Called only after activity and enrollment locks. Never fetch a draft, answer or grade.
export type ContextSource = 'LECTURE' | 'INTERACTIVE' | 'CLASSROOM';
export async function activityMoment(
  client: PoolClient,
  key: (string | number)[],
  input: Moment | null,
  context?: { source: ContextSource; entered: boolean },
) {
  const digest = (values: unknown[]) =>
    createHash('sha256').update(JSON.stringify(values)).digest('hex');
  const table = context ? 'zhiban_learner.context_moments' : 'zhiban_learner.activity_moments';
  const identity = context ? [...key, context.source] : key;
  if (input)
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [digest(identity)]);
  const [attempt] = context
    ? []
    : (
        await client.query(
          `SELECT t.id,t.revision,t.attempt_no,t.status,t.updated_at>s.submitted_at AS revising,
  EXISTS(SELECT 1 FROM zhiban_assessment.publications p WHERE p.tenant_id=t.tenant_id AND p.submission_id=s.id) AS feedback
  FROM zhiban_learning.attempts t LEFT JOIN LATERAL
  (SELECT id,submitted_at FROM zhiban_learning.submissions WHERE tenant_id=$1 AND attempt_id=t.id ORDER BY version DESC LIMIT 1) s ON true
  WHERE t.tenant_id=$1 AND t.offering_id=$2 AND t.activity_id=$3 AND t.activity_version=$4
  AND t.enrollment_id=$5 AND t.started_at>=$6 AND t.membership_id=$7 ORDER BY t.attempt_no DESC LIMIT 1 FOR SHARE OF t`,
          key,
        )
      ).rows;
  const stage: Stage = context
    ? context.entered
      ? 'PRACTICE'
      : 'START'
    : !attempt
      ? 'START'
      : attempt.revising
        ? 'RETRY'
        : attempt.status === 'SUBMITTED'
          ? attempt.feedback
            ? 'FEEDBACK'
            : 'SUBMITTED'
          : attempt.attempt_no > 1
            ? 'RETRY'
            : 'PRACTICE';
  const work = digest([attempt?.id, attempt?.revision, stage]);
  const now = Number(
    (await client.query('SELECT floor(extract(epoch from clock_timestamp())*1000)::bigint AS ms'))
      .rows[0].ms,
  );
  const since = Date.parse(localDay(now) + 'T00:00:00+08:00') - 29 * 86400000;
  const rows = (
    await client.query<Sample & { token: string }>(
      `SELECT id,stage,work,decision,at_ms::float8 AS at,token,
    CASE WHEN decision='ANSWER' THEN jsonb_build_object('confidence',confidence,'difficulty',difficulty,'mood',mood) END AS ratings
    FROM ${table} WHERE tenant_id=$1 AND offering_id=$2 AND activity_id=$3 AND activity_version=$4
    AND enrollment_id=$5 AND enrolled_at=$6 AND membership_id=$7 AND at_ms>=$8 ${context ? 'AND source=$9' : ''} ORDER BY at_ms DESC,id DESC`,
      [...key, since, ...(context ? [context.source] : [])],
    )
  ).rows;
  const token = () => digest([...identity, work, localDay(now), rows[0]?.id]);
  if (input) {
    const { decision, ratings, token: provided } = input;
    const prior = rows.find((r) => r.token === provided);
    if (prior) {
      requireAcademic(
        prior.decision === decision &&
          prior.ratings?.confidence === ratings?.confidence &&
          prior.ratings?.difficulty === ratings?.difficulty &&
          prior.ratings?.mood === ratings?.mood,
        'CONFLICT',
      );
    } else {
      const state = availability(rows, stage, now, work);
      requireAcademic(
        provided === token() &&
          ((state === 'OPEN' && decision !== 'ANSWER') ||
            (state === 'ACTIVE' && decision !== 'BEGIN')),
        'CONFLICT',
      );
      const id = v7();
      await client.query(
        `INSERT INTO ${table}
      (tenant_id,offering_id,activity_id,activity_version,enrollment_id,enrolled_at,membership_id,id,at_ms,stage,work,token,decision,confidence,difficulty,mood${context ? ',source' : ''})
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16${context ? ',$17' : ''})`,
        [
          ...key,
          id,
          now,
          stage,
          work,
          provided,
          decision,
          ratings?.confidence,
          ratings?.difficulty,
          ratings?.mood,
          ...(context ? [context.source] : []),
        ],
      );
      rows.unshift({ id, at: now, stage, work, token: provided, decision, ratings });
    }
  }
  const state = availability(rows, stage, now, work);
  const history = readings(rows, stage, now, work);
  return {
    state,
    stage,
    token: token(),
    remaining: state === 'ACTIVE' ? windowMs + history.find((r) => r.stage === stage)!.at - now : 0,
    suggestion: state === 'DONE' ? nextStep(history.filter((r) => r.ratings)) : null,
    history: history.map(({ at, stage, status, ratings }) => ({ at, stage, status, ratings })),
  };
}
