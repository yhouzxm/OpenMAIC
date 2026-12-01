import type { PoolClient } from 'pg';
import {
  classGradebookLimits,
  type ClassGradebookQuery,
  type ClassGradebookRow,
} from '@/lib/zhiban/application/management/class-gradebook';
import { requireAcademic, type AcademicActor } from '@/lib/zhiban/domain/academic/model';

export async function readClassGradebook(
  client: PoolClient,
  actor: AcademicActor,
  { classIds, termId, courseId, report, passingPoints }: ClassGradebookQuery,
) {
  // Roster, current enrollments and publications share one statement snapshot.
  const {
    rows: [result],
  } = await client.query<{
    scope_found: boolean;
    exceeded: boolean;
    rows: ClassGradebookRow[];
  }>(
    `WITH selected AS MATERIALIZED (
      SELECT id,code,name FROM zhiban_academic.classes WHERE tenant_id=$1 AND id=ANY($2::uuid[])
    ), scope AS MATERIALIZED (
      SELECT (SELECT count(*) FROM selected)=cardinality($2::uuid[])
        AND ($6::uuid IS NULL OR EXISTS (SELECT 1 FROM zhiban_academic.terms WHERE tenant_id=$1 AND id=$6))
        AND ($7::uuid IS NULL OR EXISTS (SELECT 1 FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$7))
        AS scope_found
    ), matching_enrollments AS NOT MATERIALIZED (
      SELECT e.membership_id,e.id AS enrollment_id,e.valid_from,o.id AS offering_id,
        c.code AS course_code,c.name AS course_name,o.code AS offering_code,o.name AS offering_name,
        t.name AS term_name,t.starts_on
      FROM zhiban_academic.enrollments e
      JOIN zhiban_academic.offerings o ON o.tenant_id=e.tenant_id AND o.id=e.offering_id
      JOIN zhiban_academic.courses c ON c.tenant_id=o.tenant_id AND c.id=o.course_id
      JOIN zhiban_academic.terms t ON t.tenant_id=o.tenant_id AND t.id=o.term_id
      WHERE e.tenant_id=$1 AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL
        AND ($6::uuid IS NULL OR o.term_id=$6) AND ($7::uuid IS NULL OR o.course_id=$7)
    ), students AS MATERIALIZED (
      SELECT c.code AS class_code,c.name AS class_name,m.membership_id,d.student_no,
        coalesce(nullif(d.formal_name,''),nullif(p.display_name,'')) AS student_name
      FROM selected c JOIN zhiban_academic.class_members m ON m.tenant_id=$1 AND m.class_id=c.id AND m.active
      LEFT JOIN zhiban_profile.directory_records d USING(tenant_id,membership_id)
      LEFT JOIN zhiban_academic.people p USING(tenant_id,membership_id)
      WHERE (SELECT scope_found FROM scope) AND (
        ($8<>'below-passing' AND $6::uuid IS NULL AND $7::uuid IS NULL) OR EXISTS (
          SELECT 1 FROM matching_enrollments e WHERE e.membership_id=m.membership_id
        )
      )
      LIMIT ($4::int+1)
    ), enrolled AS MATERIALIZED (
      SELECT s.*,e.enrollment_id,e.valid_from,e.offering_id,e.course_code,e.course_name,
        e.offering_code,e.offering_name,e.term_name,e.starts_on
      FROM students s LEFT JOIN matching_enrollments e ON e.membership_id=s.membership_id AND $8<>'roster'
      WHERE (SELECT count(*) FROM students)<=$4
      LIMIT ($5::int+1)
    ), requested AS MATERIALIZED (
      SELECT e.*,a.activity_id,a.activity_title,a.activity_version,a.kind
      FROM enrolled e CROSS JOIN LATERAL (
        SELECT NULL::uuid AS activity_id,NULL::text AS activity_title,NULL::integer AS activity_version,
          CASE WHEN $8='roster' THEN 'ROSTER' WHEN e.enrollment_id IS NULL THEN 'UNENROLLED' ELSE 'TOTAL' END AS kind
        UNION ALL
        SELECT v.activity_id,v.title,v.version,'ACTIVITY'
        FROM zhiban_learning.activities p JOIN zhiban_learning.activity_versions v
          ON v.tenant_id=p.tenant_id AND v.activity_id=p.id AND v.version=p.published_version
        WHERE $8='gradebook' AND p.tenant_id=$1 AND p.offering_id=e.offering_id AND p.status='PUBLISHED'
        AND NOT EXISTS (SELECT 1 FROM zhiban_learning.quiz_definitions q
          WHERE q.tenant_id=p.tenant_id AND q.activity_id=p.id AND q.mode='PRACTICE')
      ) a LIMIT ($5::int+1)
    ), bounds AS MATERIALIZED (
      SELECT (SELECT scope_found FROM scope) AS scope_found,
        (SELECT count(*) FROM students)>$4 OR (SELECT count(*) FROM requested)>$5 AS exceeded
    ), export_rows AS (
      SELECT r.class_code,r.class_name,r.student_no,r.student_name,r.term_name,r.course_code,r.course_name,
        r.offering_code,r.offering_name,r.kind,r.activity_title,r.activity_version,
        CASE WHEN r.kind='ROSTER' THEN 'ENROLLED'
          WHEN r.kind='UNENROLLED' THEN 'UNENROLLED'
          WHEN r.kind='TOTAL' AND f.version IS NULL THEN 'AWAITING_TOTAL'
          WHEN r.kind='TOTAL' OR g.version IS NOT NULL THEN 'PUBLISHED'
          WHEN a.id IS NULL THEN 'NOT_STARTED'
          WHEN s.id IS NULL THEN 'IN_PROGRESS' ELSE 'AWAITING_GRADE' END AS state,
        coalesce(g.score_points,f.score_points) AS score_points,
        CASE WHEN f.version IS NOT NULL THEN 10000 ELSE g.max_points END AS max_points,
        coalesce(g.version,f.version) AS grade_version
      FROM requested r
      LEFT JOIN LATERAL (SELECT version,score_points FROM zhiban_finalgrade.publications
        WHERE r.kind='TOTAL' AND tenant_id=$1 AND offering_id=r.offering_id AND membership_id=r.membership_id
        AND enrollment_id=r.enrollment_id AND enrollment_from=r.valid_from ORDER BY version DESC LIMIT 1) f ON true
      LEFT JOIN LATERAL (SELECT id FROM zhiban_learning.attempts
        WHERE tenant_id=$1 AND offering_id=r.offering_id AND membership_id=r.membership_id
        AND enrollment_id=r.enrollment_id AND started_at>=r.valid_from
        AND activity_id=r.activity_id AND activity_version=r.activity_version ORDER BY attempt_no DESC LIMIT 1) a ON true
      LEFT JOIN LATERAL (SELECT id FROM zhiban_learning.submissions
        WHERE tenant_id=$1 AND attempt_id=a.id ORDER BY version DESC LIMIT 1) s ON true
      LEFT JOIN LATERAL (SELECT version,score_points,max_points FROM zhiban_assessment.publications
        WHERE tenant_id=$1 AND submission_id=s.id ORDER BY version DESC LIMIT 1) g ON true
      WHERE NOT (SELECT exceeded FROM bounds)
        AND ($8<>'below-passing' OR f.score_points IS NULL OR f.score_points<$9::int)
      ORDER BY r.class_code,r.student_no NULLS LAST,r.student_name,r.membership_id,
        r.starts_on DESC,r.offering_code,r.offering_id,r.kind DESC,r.activity_title,r.activity_id
    ) SELECT b.*,(SELECT coalesce(json_agg(export_rows),'[]') FROM export_rows) AS rows FROM bounds b`,
    [
      actor.tenantId,
      classIds,
      actor.now,
      classGradebookLimits.students,
      classGradebookLimits.records,
      termId,
      courseId,
      report,
      passingPoints,
    ],
  );
  requireAcademic(result.scope_found, 'NOT_FOUND');
  requireAcademic(!result.exceeded, 'EXPORT_LIMIT');
  return result.rows;
}
