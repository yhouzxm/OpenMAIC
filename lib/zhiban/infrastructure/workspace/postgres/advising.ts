import { progressSnapshot } from '../../curriculum/postgres/progress';
import type { PoolClient } from 'pg';
import { v7 } from 'uuid';
import {
  academicAdmin,
  academicStudent,
  academicTeacher,
  requireAcademic,
  type AcademicActor,
} from '../../../domain/academic/model';

// Both the discovery and the locked read use this same intersection. The
// web caller supplies neither a student identity nor an administrative class.
const scope = `
FROM zhiban_learner.advisor_scope s
JOIN zhiban_academic.classes c ON c.tenant_id=s.tenant_id AND c.id=s.class_id AND c.active AND c.revision=s.class_revision
JOIN zhiban_academic.class_members m ON m.tenant_id=s.tenant_id AND m.id=s.member_row AND m.active AND m.class_id=c.id AND m.revision=s.member_revision
JOIN zhiban_academic.enrollments e ON e.tenant_id=s.tenant_id AND e.id=s.enrollment_id AND e.membership_id=m.membership_id AND e.revision=s.enrollment_revision AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL
JOIN zhiban_academic.offerings o ON o.tenant_id=s.tenant_id AND o.id=e.offering_id AND o.status='OPEN' AND (o.class_id IS NULL OR o.class_id=c.id)
JOIN zhiban_academic.courses k ON k.tenant_id=s.tenant_id AND k.id=o.course_id AND k.status<>'ARCHIVED'
WHERE s.tenant_id=$1 AND s.starts<=$3 AND s.expires>$3 AND s.revoked_at IS NULL
AND (s.job='STAFF' OR c.head_teacher_id=s.actor)
AND ((s.actor=$2 AND s.actor<>m.membership_id) OR (m.membership_id=$2 AND s.outreach AND EXISTS
 (SELECT 1 FROM zhiban_learner.advisor_log l WHERE l.tenant_id=s.tenant_id AND l.scope_id=s.id AND l.action IN ('REMIND','RECOVER'))))`;
const args = (a: AcademicActor) => [a.tenantId, a.membershipId, a.now];
export class AdvisingPg {
  constructor(
    private db: PoolClient,
    private identity: PoolClient,
    private student: (id: string) => Promise<void>,
    private deadline: (t: number) => void,
    private active: (m: string) => Promise<void>,
  ) {}
  async find(a: AcademicActor, id: string | null, after: string | null) {
    return (
      await this.db.query<{ id: string; member: string; advisor: string }>(
        `SELECT s.id,m.membership_id member,s.actor advisor ${scope}
AND ($4::uuid IS NULL OR s.id=$4) AND ($5::uuid IS NULL OR s.id>$5) ORDER BY s.id LIMIT 9`,
        [...args(a), id, after],
      )
    ).rows;
  }
  async log(a: AcademicActor, id: string, action: string, seq = 0) {
    await this.db.query(
      'INSERT INTO zhiban_learner.advisor_log(tenant_id,actor,id,scope_id,action,at_ms,seq) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [a.tenantId, a.membershipId, v7(), id, action, a.now, seq],
    );
  }
  async access(
    a: AcademicActor,
    target: { id: string; member: string; advisor: string },
    action: string,
    revision?: number,
  ) {
    const { id, member, advisor } = target;
    const self = member === a.membershipId;
    const r = (
      await this.db.query(
        `SELECT s.*,m.membership_id,c.name class_name,o.id offering,o.name offering_name,o.course_id,e.valid_from,
(SELECT cv.name FROM zhiban_academic.course_versions cv WHERE cv.tenant_id=o.tenant_id AND cv.id=o.course_id AND cv.version=o.course_version) course,
(SELECT display_name FROM zhiban_academic.people WHERE tenant_id=s.tenant_id AND membership_id=m.membership_id) student
${scope} AND s.id=$4 AND m.membership_id=$5 AND s.actor=$6 FOR UPDATE OF s FOR SHARE OF m,c,o,e,k`,
        [...args(a), id, member, advisor],
      )
    ).rows[0];
    requireAcademic(r && advisor !== member, 'FORBIDDEN');
    const staff = r.job === 'STAFF';
    requireAcademic(
      self
        ? academicStudent(a) && (action === 'READ' || action === 'ACK')
        : staff
          ? academicAdmin(a)
          : !academicAdmin(a) && academicTeacher(a, r.course_id, r.offering),
      'FORBIDDEN',
    );
    await this.active(advisor);
    await this.student(member);
    const g = (
      await this.identity.query(
        `SELECT valid_until FROM zhiban_identity.role_grants WHERE tenant_id=$1 AND membership_id=$2 AND grant_id=$3 AND role_code=$4 AND revoked_at IS NULL AND valid_from<=$5 AND (valid_until IS NULL OR valid_until>$5)
AND ((scope_kind='TENANT' AND scope_id IS NULL) OR ($4='TEACHER' AND ((scope_kind='COURSE' AND scope_id=$6) OR (scope_kind='CLASS' AND scope_id=$7)))) FOR SHARE`,
        [
          a.tenantId,
          advisor,
          r.role_grant,
          staff ? 'TENANT_ADMIN' : 'TEACHER',
          a.now,
          r.course_id,
          r.offering,
        ],
      )
    ).rows[0];
    requireAcademic(g, 'FORBIDDEN');
    this.deadline(Math.min(Number(r.expires), Number(g.valid_until ?? Infinity)));
    const history = (
      await this.db.query<{ action: string; seq: number; at_ms: string }>(
        `SELECT action,seq,at_ms FROM zhiban_learner.advisor_log WHERE tenant_id=$1 AND scope_id=$2 AND seq>0 ORDER BY seq DESC LIMIT 50`,
        [a.tenantId, id],
      )
    ).rows;
    const seq = history[0]?.seq ?? 0;
    const message = (
      await this.db.query(
        `SELECT action FROM zhiban_learner.advisor_log WHERE tenant_id=$1 AND scope_id=$2 AND seq>0 AND action IN ('REMIND','RECOVER','ACK') ORDER BY seq DESC LIMIT 1`,
        [a.tenantId, id],
      )
    ).rows[0]?.action;
    const pending = message === 'REMIND' || message === 'RECOVER';
    const base = {
      id,
      seq,
      course: r.course,
      offering: r.offering,
      offeringName: r.offering_name,
      pending,
    };
    if (self && revision === undefined) {
      await this.log(a, id, 'READ');
      const activities = (
        await this.db.query(
          `SELECT b.id,b.published_version AS version,v.title
        FROM zhiban_learning.activities b JOIN zhiban_learning.activity_versions v
        ON v.tenant_id=b.tenant_id AND v.activity_id=b.id AND v.version=b.published_version
        WHERE b.tenant_id=$1 AND b.offering_id=$2 AND b.status='PUBLISHED' ORDER BY v.published_at,b.id`,
          [a.tenantId, r.offering],
        )
      ).rows;
      return { ...base, self: true, message, courseId: r.course_id, activities };
    }
    requireAcademic(
      self
        ? action === 'ACK' && pending
        : action === 'READ' || (action === 'ASSIST' ? r.assist : r.outreach && action !== 'ACK'),
      'FORBIDDEN',
    );
    if (revision !== undefined) {
      requireAcademic(seq === revision, 'CONFLICT');
      requireAcademic(!pending || !['REMIND', 'RECOVER'].includes(action), 'INVALID_STATE');
      await this.log(a, id, action, seq + 1);
      return { id, seq: seq + 1 };
    }
    await this.log(a, id, action);
    const params = [a.tenantId, r.offering, member, r.enrollment_id, r.valid_from];
    // Subject only, after authorization above. Return no evidence or grade IDs.
    const progress = await progressSnapshot(
      this.db,
      { tenantId: a.tenantId, membershipId: member, now: a.now },
      r.offering,
    );
    const completion = new Map(
      progress.rows.filter((x) => !x.stale).map((x) => [x.activityId, x.complete]),
    );
    const tasks = (
      await this.db.query(
        `SELECT b.id,v.title,x.started_at IS NOT NULL started,x.submitted,
(v.deadline_at IS NOT NULL AND v.deadline_at<$6 AND x.submitted IS NULL AND q.mode IS DISTINCT FROM 'PRACTICE') overdue,
CASE WHEN $7 THEN p.score_points END points,CASE WHEN $7 THEN p.max_points END maximum
FROM zhiban_learning.activities b JOIN zhiban_learning.activity_versions v ON v.tenant_id=b.tenant_id AND v.activity_id=b.id AND v.version=b.published_version
LEFT JOIN zhiban_learning.quiz_definitions q ON q.tenant_id=b.tenant_id AND q.activity_id=b.id
LEFT JOIN LATERAL (SELECT t.started_at,u.id submitted FROM zhiban_learning.attempts t LEFT JOIN zhiban_learning.submissions u ON u.tenant_id=t.tenant_id AND u.attempt_id=t.id
 WHERE t.tenant_id=b.tenant_id AND t.offering_id=$2 AND t.membership_id=$3 AND t.enrollment_id=$4 AND t.started_at>=$5 AND t.activity_id=b.id AND t.activity_version=v.version
 ORDER BY t.attempt_no DESC,u.version DESC LIMIT 1) x ON true
LEFT JOIN zhiban_assessment.grades g ON g.tenant_id=b.tenant_id AND g.submission_id=x.submitted
LEFT JOIN zhiban_assessment.publications p ON p.tenant_id=g.tenant_id AND p.grade_id=g.id AND p.version=g.published_version AND p.submission_id=x.submitted
WHERE b.tenant_id=$1 AND b.offering_id=$2 AND b.status='PUBLISHED' ORDER BY v.published_at,b.id`,
        [...params, a.now, r.scores],
      )
    ).rows.map((t) => ({
      title: t.title,
      started: t.started,
      overdue: t.overdue,
      submitted: !!t.submitted,
      points: t.points,
      maximum: t.maximum,
      complete: completion.get(t.id),
    }));
    const finalPoints = r.scores
      ? (
          await this.db.query(
            `SELECT score_points FROM zhiban_finalgrade.publications
      WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3 AND enrollment_id=$4 AND enrollment_from=$5 ORDER BY version DESC LIMIT 1`,
            params,
          )
        ).rows[0]?.score_points
      : undefined;
    const issues = r.support
      ? (
          await this.db.query(
            `SELECT 'HELP' kind,state,updated_at FROM zhiban_learner.activity_support WHERE activity_id IS NOT NULL AND tenant_id=$1 AND offering_id=$2 AND membership_id=$3 AND enrollment_id=$4 AND enrolled_at=$5
UNION ALL SELECT 'CASE',state,updated_at FROM zhiban_followup.cases WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3 AND enrollment_id=$4 AND created_at>=$5 ORDER BY updated_at DESC`,
            params,
          )
        ).rows
      : [];
    return {
      ...base,
      self: false,
      finalPoints,
      progress: progress.configured
        ? { required: progress.required, satisfied: progress.satisfied }
        : null,
      job: r.job,
      group: r.class_id,
      className: r.class_name,
      person: r.member_row,
      name: r.student || '未登记姓名',
      tasks,
      issues,
      history: r.outreach ? history : [],
      outreach: r.outreach,
      assist: r.assist,
    };
  }
}
