import { activeContext, contextMoment } from './context-moment';
import { progressBarrier } from '../../curriculum/postgres/progress';
import { courseworkTrend } from './coursework-trend';
import { activityMoment } from './activity-moment';
import { createHash } from 'node:crypto';
import { v7 } from 'uuid';
import type { PoolClient } from 'pg';
import {
  AcademicError,
  type AcademicActor,
  requireAcademic,
} from '@/lib/zhiban/domain/academic/model';
import {
  advanceSupport,
  supportFacts,
  type SupportEvidence,
  type SupportCommand,
  type SupportStep,
} from '@/lib/zhiban/application/workspace/support';
import { LearningPgTransaction } from '../../learning/postgres/transaction';

// Reuse the workspace's visible CTE. Keep messages out of the dashboard and page only active relationships.
export function supportList(teacher: boolean) {
  return `SELECT h.id,v.id AS offering_id,v.course_id,v.course_name,v.name,coalesce(h.activity_id,h.context_id) AS activity_id,h.activity_version AS version,
  h.context_source,coalesce(av.title,h.context_title) AS title,h.state,h.updated_at,${teacher ? 'p.display_name' : 'NULL'} AS student_name
 FROM visible v
 JOIN zhiban_learner.activity_support h ON h.tenant_id=$1 AND h.offering_id=v.id
 JOIN zhiban_academic.enrollments e ON e.tenant_id=h.tenant_id AND e.id=h.enrollment_id
 AND e.membership_id=h.membership_id AND e.valid_from=h.enrolled_at AND e.status='ACTIVE' AND e.valid_until IS NULL AND e.valid_from<=$3
 LEFT JOIN zhiban_learning.activities a ON a.tenant_id=$1 AND a.id=h.activity_id AND a.offering_id=v.id AND a.status='PUBLISHED' AND a.published_version=h.activity_version
 LEFT JOIN zhiban_learning.activity_versions av ON av.tenant_id=$1 AND av.activity_id=a.id AND av.version=h.activity_version
 LEFT JOIN zhiban_academic.people p ON p.tenant_id=$1 AND p.membership_id=h.membership_id
 WHERE (av.activity_id IS NOT NULL OR h.context_id IS NOT NULL) AND ${teacher ? 'v.teacher AND h.membership_id<>$2' : 'v.student AND NOT v.teacher AND h.membership_id=$2'}
 AND (CASE WHEN $10::text='' THEN h.state<>'CLOSED' ELSE h.state=$10 END) AND ($6::uuid IS NULL OR h.id<$6) ORDER BY h.id DESC`;
}
export async function activitySupport(
  client: PoolClient,
  actor: AcademicActor,
  x: SupportCommand,
  guard?: PoolClient,
) {
  if ('source' in x && x.source) await progressBarrier(client, actor, x.offering);
  const access = await new LearningPgTransaction(client).access(actor, x.offering);
  const teacher = access.mode === 'TEACHER',
    tenant = actor.tenantId,
    member = actor.membershipId;
  if ('trend' in x) {
    requireAcademic(access.offering.status === 'OPEN', 'CONFLICT');
    const decisions = x.action === 'DECISIONS';
    requireAcademic(!decisions || teacher, 'FORBIDDEN');
    return {
      ...(await courseworkTrend(client, actor, x.offering, teacher, guard, decisions)),
      ...(teacher ? { course: access.offering.course_id } : {}),
    };
  }
  if ('sampling' in x && x.source) {
    requireAcademic(!teacher && access.enrollmentId, 'FORBIDDEN');
    requireAcademic(
      guard && access.offering.status === 'OPEN' && x.version <= 2147483647,
      'CONFLICT',
    );
    return contextMoment(client, guard, actor, x, x.source, String(access.enrollmentId));
  }
  const target = 'id' in x ? x.id : null;
  requireAcademic(!teacher || target, 'FORBIDDEN');
  const params = [tenant, x.offering, x.activity, x.version];
  const source = x.source ?? null;
  requireAcademic(access.offering.status === 'OPEN' && x.version <= 2147483647, 'CONFLICT');
  const [a] = source
    ? []
    : (
        await client.query(
          `SELECT a.activity_type,av.title,av.deadline_at,av.allow_resubmit
 FROM zhiban_learning.activities a JOIN zhiban_learning.activity_versions av
 ON av.tenant_id=a.tenant_id AND av.activity_id=a.id AND av.version=a.published_version
 WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.id=$3 AND a.published_version=$4
 AND a.status='PUBLISHED' AND a.activity_type IN ('TEXT_RESPONSE','QUIZ') FOR SHARE OF a`,
          params,
        )
      ).rows;
  requireAcademic(a || source, 'CONFLICT');
  // Lock the active enrollment before the support record. Re-enrollment never revives a request.
  const [e] = (
    await client.query(
      `SELECT e.id,e.membership_id,e.valid_from,p.display_name
 FROM zhiban_academic.enrollments e LEFT JOIN zhiban_academic.people p
 ON p.tenant_id=e.tenant_id AND p.membership_id=e.membership_id
 WHERE e.tenant_id=$1 AND e.offering_id=$2 AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL
 AND ($4::uuid IS NULL OR e.id=$4)
 AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM zhiban_learner.activity_support h WHERE h.tenant_id=e.tenant_id
 AND h.id=$5 AND h.enrollment_id=e.id AND h.enrolled_at=e.valid_from AND coalesce(h.activity_id,h.context_id)=$6 AND h.activity_version=$7
 AND h.context_source IS NOT DISTINCT FROM $8))
 FOR SHARE OF e`,
      [
        tenant,
        x.offering,
        actor.now,
        teacher ? null : access.enrollmentId,
        target,
        x.activity,
        x.version,
        source,
      ],
    )
  ).rows;
  requireAcademic(
    e && (teacher ? e.membership_id !== member : e.membership_id === member),
    'FORBIDDEN',
  );
  if ('sampling' in x) {
    requireAcademic(!teacher, 'FORBIDDEN');
    return activityMoment(client, [...params, e.id, e.valid_from, member], x.sampling);
  }
  // Only a live, authorized resource or dispatch may originate a new thread.
  // Once sent, the confirmed request belongs to this enrollment. An ended
  // session can still be reviewed, but can no longer issue a return link.
  let context: Awaited<ReturnType<typeof activeContext>> | undefined;
  if (source && (!target || (!teacher && x.action === 'DETAIL'))) {
    requireAcademic(guard, 'UNAVAILABLE');
    try {
      context = await activeContext(client, guard, actor, x, source, e.valid_from);
    } catch (err) {
      if (
        !target ||
        !(err instanceof AcademicError) ||
        !['CONFLICT', 'PROGRESS_BLOCKED', 'INVALID_STATE'].includes(err.code)
      )
        throw err;
    }
  }
  const [h] = (
    await client.query(
      `SELECT id,state,revision,difficulty,context_title FROM zhiban_learner.activity_support
 WHERE tenant_id=$1 AND offering_id=$2 AND coalesce(activity_id,context_id)=$3 AND activity_version=$4 AND context_source IS NOT DISTINCT FROM $8
 AND enrollment_id=$5 AND enrolled_at=$6 AND ($7::uuid IS NULL OR id=$7)
 ORDER BY (state<>'CLOSED') DESC,id DESC LIMIT 1 FOR UPDATE`,
      [...params, e.id, e.valid_from, target, source],
    )
  ).rows;
  requireAcademic(!target || h, 'FORBIDDEN');
  const title = source
    ? { LECTURE: '讲义阅读', INTERACTIVE: '交互课件', CLASSROOM: '课堂任务' }[source] +
      (context?.unit?.title ? ' · ' + context.unit.title : '')
    : null;
  const [last] = source
    ? []
    : (
        await client.query(
          `SELECT t.id AS attempt,t.attempt_no AS practice,t.revision::text,s.id AS submission,s.version
 FROM zhiban_learning.attempts t LEFT JOIN LATERAL
 (SELECT id,version FROM zhiban_learning.submissions WHERE tenant_id=$1 AND attempt_id=t.id ORDER BY version DESC LIMIT 1) s ON true
 WHERE t.tenant_id=$1 AND t.offering_id=$2 AND t.activity_id=$3 AND t.activity_version=$4
 AND t.enrollment_id=$5 AND t.started_at>=$6 AND t.membership_id=$7 ORDER BY t.attempt_no DESC LIMIT 1 FOR SHARE OF t`,
          [...params, e.id, e.valid_from, e.membership_id],
        )
      ).rows;
  const current: SupportEvidence = last ?? {
    attempt: null,
    submission: null,
    revision: null,
    version: null,
    practice: null,
  };
  const steps = h
    ? (
        await client.query<SupportStep & Record<string, unknown>>(
          `SELECT action,actor_role,happened_at,message,strategy,strategy_version,next_step,evidence
 FROM zhiban_learner.support_steps WHERE tenant_id=$1 AND request_id=$2 ORDER BY revision`,
          [tenant, h.id],
        )
      ).rows
    : [];
  const token = createHash('sha256')
    .update(
      JSON.stringify([
        ...params,
        member,
        e.id,
        e.valid_from,
        h?.id,
        h?.revision,
        current,
        source,
        ...(!target && context ? [context.unit?.id, title] : []),
      ]),
    )
    .digest('hex');
  // A later attempt must never rewrite the evidence seen when a teacher closed a request.
  const snapshot = target && h.state === 'CLOSED' ? steps.at(-1)!.evidence : current;
  const facts = supportFacts(steps, snapshot);
  if (x.action === 'CONTEXT' || x.action === 'DETAIL') {
    const request = target || h?.state !== 'CLOSED' ? h : null;
    return {
      ...(source
        ? {
            activity_type: source,
            title: request?.context_title ?? title,
            returnUnit: context?.unit?.id,
            returnSession: context?.session,
          }
        : a),
      teacher,
      token,
      course_id: access.offering.course_id,
      offering_name: access.offering.name,
      student_name: teacher ? e.display_name : undefined,
      started: !!snapshot.attempt,
      submitted: snapshot.version,
      submissionId:
        teacher && !source && a.activity_type === 'TEXT_RESPONSE' && request?.state !== 'CLOSED'
          ? snapshot.submission
          : undefined,
      request: request
        ? {
            ...request,
            facts,
            comparisons: steps.flatMap((reply, i) => {
              if (reply.action !== 'REPLY') return [];
              const next = steps.findIndex((s, j) => j > i && s.action === 'REPLY');
              const round = steps.slice(i, next < 0 ? steps.length : next);
              const end =
                round.find((s) => s.action === 'MORE')?.evidence ??
                steps[next]?.evidence ??
                snapshot;
              return [
                {
                  strategy: reply.strategy,
                  version: reply.strategy_version,
                  before: reply.evidence.version,
                  after: end.version,
                  attempts: [reply.evidence.practice, end.practice],
                  ...supportFacts(round, end),
                },
              ];
            }),
            steps: steps.map(({ evidence, ...s }) => ({
              ...s,
              impact: evidence.impact,
              submissionVersion: evidence.version,
              attemptNo: evidence.practice,
            })),
          }
        : null,
    };
  }
  let id: string, revision: number;
  if (x.action === 'SEND' && 'difficulty' in x) {
    requireAcademic(!teacher && x.token === token && (!h || h.state === 'CLOSED'), 'CONFLICT');
    id = v7();
    revision = 1;
    const write = await client.query(
      `INSERT INTO zhiban_learner.activity_support
 (tenant_id,offering_id,activity_id,activity_version,id,enrollment_id,enrolled_at,membership_id,difficulty,state,revision,updated_at,context_source,context_id,context_title)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING',1,$10,$11,$12,$13) ON CONFLICT DO NOTHING`,
      [
        tenant,
        x.offering,
        source ? null : x.activity,
        x.version,
        id,
        e.id,
        e.valid_from,
        member,
        x.difficulty,
        actor.now,
        source,
        source ? x.activity : null,
        title,
      ],
    );
    requireAcademic(write.rowCount === 1, 'CONFLICT');
  } else {
    requireAcademic(target && h && 'revision' in x && x.revision === h.revision, 'CONFLICT');
    if ('token' in x) requireAcademic(x.token === token, 'CONFLICT');
    const state = advanceSupport(h.state, x.action, teacher, facts);
    id = h.id;
    revision = h.revision + 1;
    await client.query(
      'UPDATE zhiban_learner.activity_support SET state=$3,revision=$4,updated_at=$5 WHERE tenant_id=$1 AND id=$2',
      [tenant, id, state, revision, actor.now],
    );
  }
  const reply = 'strategy' in x ? x : null;
  await client.query(
    `INSERT INTO zhiban_learner.support_steps
 (tenant_id,request_id,revision,actor_id,actor_role,happened_at,action,message,strategy,strategy_version,next_step,evidence)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      tenant,
      id,
      revision,
      member,
      access.mode,
      actor.now,
      x.action,
      'message' in x ? x.message : null,
      reply?.strategy,
      reply ? 1 : null,
      reply?.nextStep,
      'impact' in x && x.impact ? { ...current, impact: x.impact } : current,
    ],
  );
  return { id, revision };
}
