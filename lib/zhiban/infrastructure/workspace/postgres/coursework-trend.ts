import {
  supportBands,
  supportPriority,
  type SupportState,
} from '@/lib/zhiban/application/workspace/support';
import { requireAcademic } from '@/lib/zhiban/domain/academic/model';
import { publishedContexts } from './context-moment';
import type { PoolClient } from 'pg';
import type { AcademicActor } from '@/lib/zhiban/domain/academic/model';
import { localDay } from '@/lib/zhiban/domain/pbl/moments';

// One snapshot per authorized offering. The staff projection never queries private moments.
export async function courseworkTrend(
  client: PoolClient,
  actor: AcademicActor,
  offering: string,
  teacher: boolean,
  guard?: PoolClient,
  decisions = false,
) {
  requireAcademic(!decisions || teacher, 'FORBIDDEN');
  const today = localDay(actor.now);
  const since = Date.parse(today + 'T00:00:00+08:00') - 29 * 86400000;
  const current = guard ? await publishedContexts(client, guard, actor.tenantId, offering) : null;
  const contexts = !current
    ? ''
    : `, pins AS (
    SELECT * FROM jsonb_to_recordset($6::jsonb) AS x(id uuid,version int,source text)
  ), dispatch AS (
    SELECT d.id,d.target_version FROM zhiban_classroom.dispatches d
    WHERE d.tenant_id=$1 AND d.offering_id=$2 AND (
      (d.kind='LECTURE' AND EXISTS(SELECT 1 FROM pins p WHERE p.id=d.target_id AND p.version::text=d.target_version))
      OR (d.kind='ACTIVITY' AND d.target_id=ANY($7::uuid[]) AND EXISTS(SELECT 1 FROM activities a WHERE a.id=d.target_id AND a.published_version::text=d.target_version))
    )
  )`;
  const privateSeries = teacher
    ? ''
    : `, answers AS (
   SELECT 'COURSEWORK' AS source,m.at_ms,m.id,m.confidence,m.mood,m.difficulty
   FROM zhiban_learner.activity_moments m JOIN roster e ON e.id=m.enrollment_id AND e.valid_from=m.enrolled_at AND e.membership_id=m.membership_id
   JOIN activities a ON a.id=m.activity_id AND a.published_version=m.activity_version
   WHERE m.tenant_id=$1 AND m.offering_id=$2 AND m.decision='ANSWER' AND m.at_ms BETWEEN $5 AND $4
   ${
     !current
       ? ''
       : `UNION ALL
   SELECT m.source,m.at_ms,m.id,m.confidence,m.mood,m.difficulty
   FROM zhiban_learner.context_moments m JOIN roster e ON e.id=m.enrollment_id AND e.valid_from=m.enrolled_at AND e.membership_id=m.membership_id
   WHERE m.tenant_id=$1 AND m.offering_id=$2 AND m.decision='ANSWER' AND m.at_ms BETWEEN $5 AND $4
   AND (EXISTS(SELECT 1 FROM pins p WHERE p.source=m.source AND p.id=m.activity_id AND p.version=m.activity_version)
    OR (m.source='CLASSROOM' AND EXISTS(SELECT 1 FROM dispatch d WHERE d.id=m.activity_id AND d.target_version=m.activity_version::text)))`
   }
 ), latest AS (
   SELECT DISTINCT ON(day,source) ((at_ms+28800000)/86400000) AS day,* FROM answers ORDER BY day,source,at_ms DESC,id DESC
 ), personal AS (
   SELECT day,(array_agg(confidence ORDER BY at_ms DESC,id DESC))[1] AS confidence,
    (array_agg(mood ORDER BY at_ms DESC,id DESC))[1] AS mood,
    (array_agg(difficulty ORDER BY at_ms DESC,id DESC))[1] AS difficulty,
    jsonb_object_agg(source,jsonb_build_object('confidence',confidence,'difficulty',difficulty,'mood',mood)) AS contexts
    FROM latest GROUP BY day
 )`;
  const base = `
 WITH roster AS (
   SELECT id,membership_id,valid_from FROM zhiban_academic.enrollments
   WHERE tenant_id=$1 AND offering_id=$2 AND status='ACTIVE' AND valid_until IS NULL AND valid_from<=$4
   AND membership_id ${teacher ? '<>' : '='} $3
 ), activities AS (
   SELECT id,published_version FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2
   AND status='PUBLISHED' AND activity_type IN ('TEXT_RESPONSE','QUIZ')
 ) ${contexts}, requests AS (
   SELECT h.id,h.enrollment_id,h.membership_id,h.offering_id,coalesce(h.activity_id,h.context_id) AS activity_id,
     h.activity_version,h.state,h.updated_at,h.difficulty,h.context_source,coalesce(av.title,h.context_title) AS title
   FROM zhiban_learner.activity_support h
   JOIN roster e ON e.id=h.enrollment_id AND e.membership_id=h.membership_id AND e.valid_from=h.enrolled_at
   LEFT JOIN activities a ON a.id=h.activity_id AND a.published_version=h.activity_version
   LEFT JOIN zhiban_learning.activity_versions av ON av.tenant_id=$1 AND av.activity_id=a.id AND av.version=h.activity_version
   WHERE h.tenant_id=$1 AND h.offering_id=$2 AND (av.activity_id IS NOT NULL OR h.context_id IS NOT NULL)
 ), events AS (
   SELECT s.happened_at AS at,s.action AS kind,h.enrollment_id FROM zhiban_learner.support_steps s JOIN requests h ON h.id=s.request_id
   WHERE s.tenant_id=$1 AND s.happened_at BETWEEN $5 AND $4 AND s.action IN ('SEND','MORE','REPLY','ADOPTED','RESOLVED','REVIEW','CLOSE')
   UNION ALL
   SELECT s.submitted_at,CASE WHEN s.version>1 OR t.attempt_no>1 THEN 'RETRY' ELSE 'SUBMIT' END,e.id
   FROM zhiban_learning.attempts t JOIN roster e ON e.id=t.enrollment_id AND e.membership_id=t.membership_id AND t.started_at>=e.valid_from
   JOIN activities a ON a.id=t.activity_id AND a.published_version=t.activity_version
   JOIN zhiban_learning.submissions s ON s.tenant_id=t.tenant_id AND s.attempt_id=t.id
   WHERE t.tenant_id=$1 AND t.offering_id=$2 AND s.submitted_at BETWEEN $5 AND $4
   ${
     !current
       ? ''
       : `UNION ALL
   SELECT ce.entered_at,'ENTER',e.id FROM zhiban_classroom.entries ce JOIN dispatch d ON d.id=ce.dispatch_id
    JOIN roster e ON e.membership_id=ce.membership_id AND ce.entered_at>=e.valid_from
   WHERE ce.tenant_id=$1 AND ce.entered_at BETWEEN $5 AND $4`
   }
 )`;
  const params = [
    actor.tenantId,
    offering,
    actor.membershipId,
    actor.now,
    since,
    ...(current ? [JSON.stringify(current.pins), current.activities] : []),
  ];
  if (decisions) {
    // One snapshot. Return no persistent learner identifiers, personal ratings, messages or answers.
    const { rows } = await client.query<{
      name: string | null;
      days: Record<string, Record<string, number>>;
      latest: Record<string, string>;
      cases: Array<{ state: SupportState; reports: number; impact: number | null }>;
    }>(
      base +
        `,
      counts AS (
        SELECT enrollment_id, date '1970-01-01'+((at+28800000)/86400000)::int AS day,kind,count(*) AS n,max(at) AS last_at
        FROM events GROUP BY 1,2,3
      ), daily AS (
        SELECT enrollment_id,day,jsonb_object_agg(kind,n) AS counts,(array_agg(kind ORDER BY last_at DESC,kind))[1] AS latest FROM counts GROUP BY 1,2
      ), series AS (
        SELECT enrollment_id,jsonb_object_agg(day::text,counts) AS days,jsonb_object_agg(day::text,latest) AS latest FROM daily GROUP BY 1
      ), signals AS (
        SELECT h.id,count(DISTINCT ((s.happened_at+28800000)/86400000)) AS reports,
          (array_agg(s.evidence->'impact' ORDER BY s.revision DESC))[1] AS impact
        FROM requests h JOIN zhiban_learner.support_steps s ON s.tenant_id=$1 AND s.request_id=h.id
        WHERE s.action IN ('SEND','MORE') AND s.happened_at BETWEEN $5 AND $4 GROUP BY h.id
      ), last_reply AS (
        SELECT DISTINCT ON(s.request_id) s.request_id,s.revision,s.strategy,s.strategy_version,
             s.evidence->>'submission' AS baseline
        FROM zhiban_learner.support_steps s JOIN requests h ON h.id=s.request_id
        WHERE s.tenant_id=$1 AND s.action='REPLY' AND s.happened_at BETWEEN $5 AND $4
        ORDER BY s.request_id,s.revision DESC
      ), comparison AS (
        SELECT r.request_id,r.strategy,r.strategy_version,
          bool_or(t.action='ADOPTED') AS adopted,bool_or(t.action='RESOLVED') AS resolved,
          bool_or(t.action='MORE') AS more,bool_or(t.action IN ('REVIEW','CLOSE')) AS reviewed,
          bool_or(t.evidence->>'submission' IS NOT NULL AND (t.evidence->>'submission') IS DISTINCT FROM r.baseline) AS submitted
        FROM last_reply r JOIN zhiban_learner.support_steps t ON t.tenant_id=$1 AND t.request_id=r.request_id AND t.revision>=r.revision
        GROUP BY r.request_id,r.strategy,r.strategy_version
      ), histories AS (
        SELECT h.enrollment_id,jsonb_agg(jsonb_build_object(
          'id',h.id,'activity_id',h.activity_id,'offering_id',h.offering_id,'version',h.activity_version,
          'title',h.title,'context_source',h.context_source,'state',h.state,'category',h.difficulty,'reports',coalesce(s.reports,0),
          'impact',s.impact,'comparison',to_jsonb(c)-'request_id','updated',h.updated_at) ORDER BY h.updated_at DESC,h.id) AS cases
        FROM requests h LEFT JOIN signals s ON s.id=h.id LEFT JOIN comparison c ON c.request_id=h.id
        WHERE h.state<>'CLOSED' OR h.updated_at BETWEEN $5 AND $4 GROUP BY h.enrollment_id
      )
      SELECT p.display_name AS name,coalesce(d.days,'{}') AS days,coalesce(d.latest,'{}') AS latest,coalesce(h.cases,'[]') AS cases
      FROM roster e LEFT JOIN zhiban_academic.people p ON p.tenant_id=$1 AND p.membership_id=e.membership_id
      LEFT JOIN series d ON d.enrollment_id=e.id LEFT JOIN histories h ON h.enrollment_id=e.id
      ORDER BY p.display_name,e.id`,
      params,
    );
    return {
      today,
      bands: supportBands,
      learners: rows.map((r) => ({
        ...r,
        cases: r.cases.map((q) => ({
          ...q,
          priority: supportPriority(q.state, q.reports, q.impact),
        })),
      })),
    };
  }
  const {
    rows: [result],
  } = await client.query(
    base +
      `, counts AS (
   SELECT ((at+28800000)/86400000) AS day,kind,count(*) AS n FROM events GROUP BY 1,2
 ), days AS (SELECT day,jsonb_object_agg(kind,n) AS metrics FROM counts GROUP BY day)
 ${privateSeries}
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('day',date '1970-01-01'+day::integer)
 || coalesce(metrics,'{}'::jsonb) ${teacher ? '' : "|| coalesce(to_jsonb(p)-'day','{}'::jsonb)"} ORDER BY day),'[]')
 FROM days ${teacher ? '' : 'FULL JOIN personal p USING(day)'}) AS days,
 (SELECT coalesce(jsonb_agg(q),'[]') FROM (
 SELECT h.id,h.offering_id,h.activity_id,h.activity_version AS version,h.state,h.title,h.context_source,h.updated_at
 ${teacher ? ',p.display_name AS student_name,h.difficulty AS category' : ''}
 FROM requests h
 ${teacher ? 'LEFT JOIN zhiban_academic.people p ON p.tenant_id=$1 AND p.membership_id=h.membership_id' : ''}
 WHERE h.state<>'CLOSED' ORDER BY CASE h.state WHEN 'MORE' THEN 1 WHEN 'PENDING' THEN 2 WHEN 'REVIEW' THEN 3 ELSE 4 END,h.updated_at,h.id LIMIT 11
 ) q) AS queue`,
    params,
  );
  return {
    today,
    teacher,
    days: result.days,
    queue: result.queue.slice(0, 10),
    more: result.queue.length > 10,
  };
}
