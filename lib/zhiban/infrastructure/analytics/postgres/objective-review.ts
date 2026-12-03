import type { PoolClient } from 'pg';
import type {
  ObjectiveReviewPage,
  ObjectiveSelection,
} from '../../../application/analytics/objective-review';
import { requireAcademic, type AcademicActor } from '../../../domain/academic/model';
import { LearningPgTransaction } from '../../learning/postgres/transaction';

const pageSize = 20;

export async function readObjectiveReview(
  client: PoolClient,
  actor: AcademicActor,
  offering: string,
  selection: ObjectiveSelection | null,
): Promise<ObjectiveReviewPage> {
  const access = await new LearningPgTransaction(client).access(actor, offering, 'TEACHER');
  const comparison = selection?.comparison === true;
  const capabilities = (
    await client.query(`
    SELECT to_regclass('zhiban_curriculum.outlines') IS NOT NULL AS outline,
           to_regclass('zhiban_remediation.plans') IS NOT NULL AS remediation
  `)
  ).rows[0];
  requireAcademic(capabilities.outline, 'UNAVAILABLE');
  const remediationAvailable = capabilities.remediation === true;
  // Keep the directory, current versions, roster and all evidence in one read snapshot.
  // Attempt drafts, unpublished grades and private follow-up notes never enter the projection.
  const {
    rows: [data],
  } = await client.query<
    Omit<
      ObjectiveReviewPage,
      'next' | 'asOf' | 'remediationAvailable' | 'canManageContent' | 'comparison'
    >
  >(
    `WITH outline AS (
      SELECT published,publication_no FROM zhiban_curriculum.outlines
      WHERE tenant_id=$1 AND offering_id=$2
    ), links AS (
      SELECT DISTINCT ON (chapter->>'id',a.id)
        chapter->>'id' AS "chapterId",chapter->>'title' AS "chapterTitle",
        chapter#>>'{studyPlan,objective}' AS objective,chapter#>>'{studyPlan,criteria}' AS criteria,
        a.id AS "activityId",a.activity_type AS "activityType",v.title,v.version,ch_position,unit_position,
        CASE WHEN unit#>>'{progress,kind}'='PUBLISHED_GRADE'
               AND unit#>>'{progress,version}'=v.version::text
             THEN (unit#>>'{progress,thresholdBps}')::int END AS "thresholdBps"
      FROM outline
      CROSS JOIN LATERAL jsonb_array_elements(published) WITH ORDINALITY AS ch(chapter,ch_position)
      CROSS JOIN LATERAL jsonb_array_elements(chapter->'units') WITH ORDINALITY AS u(unit,unit_position)
      JOIN zhiban_learning.activities a ON a.tenant_id=$1 AND a.offering_id=$2
        AND a.id=(unit->>'target')::uuid AND a.status='PUBLISHED'
      JOIN zhiban_learning.activity_versions v
        ON (v.tenant_id,v.activity_id,v.version)=(a.tenant_id,a.id,a.published_version)
      WHERE unit->>'kind'='ACTIVITY' AND nullif(btrim(chapter#>>'{studyPlan,objective}'),'') IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM zhiban_learning.quiz_definitions q
          WHERE q.tenant_id=$1 AND q.activity_id=a.id AND q.mode='PRACTICE'
        )
      ORDER BY chapter->>'id',a.id,unit_position
    ), selected AS MATERIALIZED (
      SELECT * FROM links
      WHERE $4::uuid IS NULL OR (
        "chapterId"=$4::text AND "activityId"=$5 AND version=$7
        AND $6=(SELECT publication_no FROM outline)
      )
      ORDER BY ch_position,unit_position LIMIT 1
    ), reteaching AS MATERIALIZED (
      SELECT jsonb_build_object(
        'guidance',ch#>>'{studyPlan,reteaching,guidance}', 'startedAt', a.facts->'reteachingAt',
        'publication',a.facts#>'{result,publicationNo}'
      ) AS milestone
      FROM selected v CROSS JOIN outline
      CROSS JOIN LATERAL jsonb_array_elements(published) ch
      JOIN zhiban_academic.audit_events a ON a.tenant_id=$1 AND a.event_type='CURRICULUM_PUBLISH_OUTLINE'
        AND a.facts->>'offeringId'=$2::text
      WHERE ch->>'id'=v."chapterId"
        AND ch#>>'{studyPlan,reteaching,activityId}'=v."activityId"::text
        AND ch#>>'{studyPlan,reteaching,version}'=v.version::text
        AND jsonb_typeof(a.facts->'reteachingAt')='number'
        AND a.facts#>'{result,publicationNo}'<=to_jsonb(outline.publication_no)
        AND a.facts->'reteachingStarts' @> jsonb_build_array(jsonb_build_object(
          'chapterId',v."chapterId",'activityId',v."activityId",'version',v.version
        ))
      ORDER BY a.facts#>'{result,publicationNo}' DESC LIMIT 1
    ), facts AS MATERIALIZED (
      SELECT e.membership_id AS member,p.display_name AS name,
        f.id AS first_id,f.at AS first_at,f.attempt AS first_attempt,f.version AS first_version,
        l.id AS latest_id,l.at AS latest_at,l.attempt AS latest_attempt,l.version AS latest_version,
        fg.grade AS first_grade,lg.grade AS latest_grade,
        coalesce(f.id<>l.id AND EXISTS (
          SELECT 1 FROM zhiban_assessment.publications g WHERE g.tenant_id=$1
          AND g.grade_id=fg.grade_id AND btrim(g.feedback)<>'' AND g.published_at<l.at
        ),false) AS feedback_before_retry,
        CASE WHEN f.id<>l.id AND fg.maximum IS NOT NULL AND lg.maximum IS NOT NULL
          THEN round(lg.score * 100.0 / lg.maximum - fg.score * 100.0 / fg.maximum,1)
        END AS score_change,
        coalesce(lg.score::bigint * 10000 < v."thresholdBps"::bigint * lg.maximum,false) AS below_threshold,
        m.plan,
        coalesce(m.plan->>'outcome'='NEEDS_MORE' AND
          (l.at IS NULL OR (m.plan->>'reviewedAt')::bigint>=l.at),false) AS support_review
      FROM selected v JOIN zhiban_academic.enrollments e ON e.tenant_id=$1 AND e.offering_id=$2
        AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL
      LEFT JOIN reteaching mstone ON true
      LEFT JOIN zhiban_academic.people p ON (p.tenant_id,p.membership_id)=(e.tenant_id,e.membership_id)
      ${['f', 'l']
        .map((alias) => {
          const direction = alias === 'f' && !comparison ? 'ASC' : 'DESC';
          const period = comparison
            ? `AND s.submitted_at ${alias === 'f' ? '<' : '>'} (mstone.milestone->>'startedAt')::bigint`
            : '';
          return `LEFT JOIN LATERAL (
          SELECT s.id,s.submitted_at AS at,a.attempt_no AS attempt,s.version
          FROM zhiban_learning.attempts a JOIN zhiban_learning.submissions s
            ON (s.tenant_id,s.attempt_id)=(a.tenant_id,a.id)
          WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.activity_id=v."activityId"
            AND a.activity_version=v.version AND a.enrollment_id=e.id AND a.membership_id=e.membership_id
            ${period}
          ORDER BY a.attempt_no ${direction},s.version ${direction} LIMIT 1
        ) ${alias} ON true
        LEFT JOIN LATERAL (
          SELECT g.grade_id,g.score_points AS score,g.max_points AS maximum,
            jsonb_build_object('version',g.version,'score',g.score_points,'maximum',g.max_points,
              'feedback',g.feedback,'publishedAt',g.published_at) AS grade
          FROM zhiban_assessment.grades anchor
          JOIN zhiban_assessment.publications g ON (g.tenant_id,g.grade_id)=(anchor.tenant_id,anchor.id)
          WHERE anchor.tenant_id=$1 AND anchor.submission_id=${alias}.id
          ORDER BY g.version DESC LIMIT 1
        ) ${alias}g ON true`;
        })
        .join('\n')}
      ${
        remediationAvailable
          ? `LEFT JOIN LATERAL (
        SELECT jsonb_build_object('id',rp.id,'state',rp.state,'outcome',review.value,'reviewedAt',review.created_at) AS plan
        FROM zhiban_followup.cases c
        JOIN zhiban_remediation.plans rp ON (rp.tenant_id,rp.offering_id,rp.case_id)=(c.tenant_id,c.offering_id,c.id)
        LEFT JOIN LATERAL (
          SELECT value,created_at FROM zhiban_remediation.events re
          WHERE re.tenant_id=$1 AND re.plan_id=rp.id AND re.action='REVIEW_PLAN'
          ORDER BY re.revision DESC LIMIT 1
        ) review ON true
        WHERE c.tenant_id=$1 AND c.offering_id=$2 AND c.enrollment_id=e.id
          AND c.activity_id=v."activityId" AND c.activity_version=v.version AND rp.state<>'CANCELLED'
        ORDER BY rp.created_at DESC,rp.id DESC LIMIT 1
      ) m ON true`
          : 'LEFT JOIN LATERAL (SELECT NULL::jsonb AS plan) m ON true'
      }
    ), page AS (
      SELECT * FROM facts WHERE ($8::uuid IS NULL OR member>$8)
        AND (NOT $9::boolean OR below_threshold OR support_review)
      ORDER BY member LIMIT ${pageSize + 1}
    )
    SELECT
      coalesce((SELECT publication_no FROM outline),0) AS publication,
      coalesce((SELECT jsonb_agg(to_jsonb(v)-'ch_position'-'unit_position' ORDER BY ch_position,unit_position) FROM links v),'[]') AS targets,
      (SELECT to_jsonb(v)-'ch_position'-'unit_position' FROM selected v) AS selected,
      (SELECT milestone FROM reteaching) AS reteaching,
      (SELECT jsonb_build_object(
        'enrolled',count(*),'submitted',count(latest_id),'graded',count(latest_grade),
        'latestFeedback',count(*) FILTER (WHERE btrim(latest_grade->>'feedback')<>''),
        'retried',count(*) FILTER (WHERE first_id<>latest_id),
        'afterFeedback',count(*) FILTER (WHERE feedback_before_retry),
        'improved',count(*) FILTER (WHERE score_change>0),
        'belowThreshold',count(*) FILTER (WHERE below_threshold),
        'remediation',count(plan),'needsReview',count(*) FILTER (WHERE below_threshold OR support_review),
        'baseline',count(first_id),'paired',count(*) FILTER (WHERE first_id IS NOT NULL AND latest_id IS NOT NULL),
        'ratedPairs',count(score_change)
      ) FROM facts) AS counts,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'member',member,'name',name,
        'first',CASE WHEN first_id IS NOT NULL THEN jsonb_build_object(
          'id',first_id,'at',first_at,'attempt',first_attempt,'version',first_version,'grade',first_grade
        ) END,
        'latest',CASE WHEN latest_id IS NOT NULL THEN jsonb_build_object(
          'id',latest_id,'at',latest_at,'attempt',latest_attempt,'version',latest_version,'grade',latest_grade
        ) END,
        'feedbackBeforeRetry',feedback_before_retry,'scoreChange',score_change,'belowThreshold',below_threshold,
        'remediation',plan,'needsReview',below_threshold OR support_review
      ) ORDER BY member) FROM page),'[]') AS students`,
    [
      actor.tenantId,
      offering,
      actor.now,
      selection?.chapter ?? null,
      selection?.activity ?? null,
      selection?.publication ?? null,
      selection?.version ?? null,
      selection?.after ?? null,
      selection?.reviewOnly ?? false,
    ],
  );
  requireAcademic((!selection || data.selected) && (!comparison || data.reteaching), 'CONFLICT');
  const students = data.students.slice(0, pageSize);
  return {
    ...data,
    students,
    asOf: actor.now,
    remediationAvailable,
    canManageContent: access.canManageContent,
    comparison,
    next: data.students.length > pageSize ? students.at(-1)!.member : null,
  };
}
