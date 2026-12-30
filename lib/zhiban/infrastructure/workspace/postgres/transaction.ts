import { study } from './study';
import { teachingAssets } from './assets';
import type { AssetCommand, TemplateContent } from '../../../application/workspace/assets';
import type { AcademicContext } from '../../../application/academic/service';
import { activitySupport, supportList } from './support';
import type { SupportCommand } from '@/lib/zhiban/application/workspace/support';
import { createHash, randomUUID } from 'node:crypto';
import { canArrange, type PlanChange } from '@/lib/zhiban/application/workspace/plan';
import { requireAcademic } from '@/lib/zhiban/domain/academic/model';
import { progressSnapshot } from '../../curriculum/postgres/progress';
import type { PoolClient } from 'pg';
import type {
  WorkspaceQuery,
  WorkspaceTransaction,
} from '@/lib/zhiban/application/workspace/service';
import { academicStudent, type AcademicActor } from '@/lib/zhiban/domain/academic/model';
import { LearningPgTransaction } from '../../learning/postgres/transaction';
import { KnowledgePg } from '../../tutor/postgres/knowledge';
export class WorkspacePgTransaction implements WorkspaceTransaction {
  constructor(
    private readonly client: PoolClient,
    private readonly guard?: PoolClient,
  ) {}
  assets(
    actor: AcademicActor,
    context: AcademicContext,
    x: AssetCommand,
    content?: TemplateContent,
  ) {
    requireAcademic(this.guard, 'UNAVAILABLE');
    return teachingAssets(this.client, this.guard, actor, context, x, content);
  }
  study(actor: AcademicActor, input: unknown) {
    return study(this.client, actor, input);
  }
  support(actor: AcademicActor, x: SupportCommand) {
    return activitySupport(this.client, actor, x, this.guard);
  }
  async arrange(actor: AcademicActor, x: PlanChange) {
    const access = await new LearningPgTransaction(this.client).access(actor, x.offering);
    requireAcademic(access.mode === 'STUDENT' && access.offering.status === 'OPEN', 'FORBIDDEN');
    // Serialize with publishing and with changes to the enrollment. Never accept an enrollment from the caller.
    const a = await this.client.query(
      "SELECT published_version FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND status='PUBLISHED' FOR SHARE",
      [actor.tenantId, x.offering, x.id],
    );
    requireAcademic(a.rowCount === 1, 'NOT_FOUND');
    const [row] = (
      await this.read(actor, {
        kind: 'tasks',
        state: 'OPEN',
        q: '',
        limit: 1,
        after: null,
        offering: null,
        targets: [x.id],
      })
    ).rows;
    requireAcademic(row && row.source === x.source, 'CONFLICT');
    requireAcademic(row.scheduleAvailable, 'UNAVAILABLE');
    requireAcademic(row.planRevision === x.revision, 'CONFLICT');
    if (x.startsAt !== null) {
      requireAcademic(
        x.startsAt >= Math.floor((actor.now + 28800000) / 86400000) * 86400000 - 28800000 &&
          x.startsAt <= actor.now + 366 * 86400000,
      );
      requireAcademic(canArrange(row), 'CONFLICT');
    } else requireAcademic(row.plan, 'CONFLICT');
    const revision = randomUUID();
    const params = [
      actor.tenantId,
      actor.membershipId,
      x.offering,
      access.enrollmentId,
      x.id,
      row.version,
      revision,
      x.startsAt,
      x.minutes,
    ];
    // A tombstone retains only the concurrency token, not a cancelled date or duration.
    const changed =
      x.revision === null
        ? await this.client.query(
            `INSERT INTO zhiban_learner.personal_schedule
       (tenant_id,membership_id,offering_id,enrollment_id,enrolled_at,activity_id,activity_version,revision,starts_at,minutes)
       SELECT $1,$2,$3,$4,e.valid_from,$5,$6,$7,$8,$9 FROM zhiban_academic.enrollments e
       WHERE e.tenant_id=$1 AND e.id=$4 AND e.membership_id=$2 AND e.offering_id=$3 ON CONFLICT DO NOTHING`,
            params,
          )
        : await this.client.query(
            `UPDATE zhiban_learner.personal_schedule p SET activity_version=$6,revision=$7,starts_at=$8,minutes=$9
          FROM zhiban_academic.enrollments e WHERE p.tenant_id=$1 AND p.membership_id=$2 AND p.offering_id=$3 AND p.enrollment_id=$4
          AND p.activity_id=$5 AND p.revision=$10 AND e.tenant_id=p.tenant_id AND e.id=p.enrollment_id AND e.valid_from=p.enrolled_at`,
            [...params, x.revision],
          );
    requireAcademic(changed.rowCount === 1, 'CONFLICT');
    return { revision };
  }
  async read(actor: AcademicActor, q: WorkspaceQuery) {
    let rows: Record<string, unknown>[];
    if (q.kind === 'templates') {
      const access = await new LearningPgTransaction(this.client).authorAccess(actor, q.offering!);
      requireAcademic(access.offering.status === 'OPEN', 'FORBIDDEN');
    }
    if (q.kind === 'teachers') {
      // Teaching relationship facts only, not colleagues' Identity grants or effective authorization.
      // The canonical access check locks the caller's current assignment and course before reading.
      await new LearningPgTransaction(this.client).access(actor, q.offering!, 'TEACHER');
      rows = (
        await this.client.query(
          `WITH teachers AS (
           SELECT c.id,p.display_name AS name,c.created_at AS valid_from,'RESPONSIBLE'::text AS teacher_role
           FROM zhiban_academic.offerings o JOIN zhiban_academic.courses c ON c.tenant_id=o.tenant_id AND c.id=o.course_id
           LEFT JOIN zhiban_academic.people p ON p.tenant_id=c.tenant_id AND p.membership_id=c.owner_membership_id
           WHERE o.tenant_id=$1 AND o.id=$2 AND c.owner_membership_id IS NOT NULL
           UNION ALL
           SELECT a.id,p.display_name AS name,a.valid_from,'TUTOR'::text AS teacher_role
           FROM zhiban_academic.assignments a
           JOIN zhiban_academic.offerings o ON o.tenant_id=a.tenant_id AND o.id=a.offering_id
           JOIN zhiban_academic.courses c ON c.tenant_id=o.tenant_id AND c.id=o.course_id
           LEFT JOIN zhiban_academic.people p ON p.tenant_id=a.tenant_id AND p.membership_id=a.membership_id
           WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.status='ACTIVE' AND a.valid_from<=$3 AND a.valid_until IS NULL
           AND a.membership_id IS DISTINCT FROM c.owner_membership_id
         ) SELECT * FROM teachers WHERE ($4::uuid IS NULL OR id>$4)
           AND ($5='' OR strpos(lower(name),lower($5))>0) ORDER BY id LIMIT $6`,
          [actor.tenantId, q.offering, actor.now, q.after, q.q, q.limit + 1],
        )
      ).rows;
    } else if (q.kind === 'roster') {
      // Reuse the canonical per-resource access/locking rule; a course-list row never grants access.
      await new LearningPgTransaction(this.client).access(actor, q.offering!, 'TEACHER');
      rows = (
        await this.client.query(
          `SELECT e.id,e.membership_id,p.display_name AS name FROM zhiban_academic.enrollments e
       LEFT JOIN zhiban_academic.people p ON p.tenant_id=e.tenant_id AND p.membership_id=e.membership_id
       WHERE e.tenant_id=$1 AND e.offering_id=$2 AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL
       AND ($4::uuid IS NULL OR e.id>$4) AND ($5='' OR strpos(lower(p.display_name),lower($5))>0 OR e.membership_id::text=$5)
       ORDER BY e.id LIMIT $6`,
          [actor.tenantId, q.offering, actor.now, q.after, q.q, q.limit + 1],
        )
      ).rows;
    } else {
      const scopes = actor.grants
        .filter(
          (g) =>
            g.roleCode === 'TEACHER' &&
            g.validFrom <= actor.now &&
            (g.validUntil === null || g.validUntil > actor.now),
        )
        .map((g) => ({ kind: g.scopeKind, id: g.scopeId }));
      // Server-locked role facts only. Scope/relationship filtering happens before LIMIT.
      rows = (
        await this.client.query(
          `WITH visible AS (
       SELECT o.*,c.code AS course_code,cv.name AS course_name,cv.description AS course_description,t.name AS term_name,
        (EXISTS(SELECT 1 FROM jsonb_to_recordset($4::jsonb) AS g(kind text,id uuid)
          WHERE (g.kind='TENANT' AND g.id IS NULL) OR (g.kind='COURSE' AND g.id=o.course_id) OR (g.kind='CLASS' AND g.id=o.id))
         AND (c.owner_membership_id=$2 OR EXISTS(SELECT 1 FROM zhiban_academic.assignments a WHERE a.tenant_id=o.tenant_id AND a.offering_id=o.id AND a.membership_id=$2 AND a.status='ACTIVE' AND a.valid_from<=$3 AND a.valid_until IS NULL))) AS teacher,
        c.owner_membership_id=$2 AS responsible,
        ($5::boolean AND EXISTS(SELECT 1 FROM zhiban_academic.enrollments e WHERE e.tenant_id=o.tenant_id AND e.offering_id=o.id AND e.membership_id=$2 AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL)) AS student
       FROM zhiban_academic.offerings o JOIN zhiban_academic.courses c ON c.tenant_id=o.tenant_id AND c.id=o.course_id AND c.status<>'ARCHIVED'
       JOIN zhiban_academic.course_versions cv ON cv.tenant_id=o.tenant_id AND cv.id=o.course_id AND cv.version=o.course_version
       JOIN zhiban_academic.terms t ON t.tenant_id=o.tenant_id AND t.id=o.term_id
       WHERE o.tenant_id=$1 AND ($7='ALL' OR o.status=$7)
       AND ($8='' OR strpos(lower(o.name),lower($8))>0 OR strpos(lower(o.code),lower($8))>0 OR strpos(lower(c.code),lower($8))>0 OR strpos(lower(cv.name),lower($8))>0 OR strpos(lower(t.name),lower($8))>0 OR o.id::text=$8)
     ) ${q.kind === 'templates' ? templates : q.kind === 'tasks' ? studentTasks : q.kind === 'work' ? teachingWork : q.kind === 'reviews' ? teachingReviews : q.kind === 'inbox' || q.kind === 'requests' ? supportList(q.kind === 'inbox') : courses} LIMIT $9`,
          [
            actor.tenantId,
            actor.membershipId,
            actor.now,
            JSON.stringify(scopes),
            academicStudent(actor),
            q.after,
            q.state,
            q.kind === 'inbox' || q.kind === 'requests' ? '' : q.q,
            q.limit + 1,
            ...(q.kind === 'inbox' || q.kind === 'requests'
              ? [q.q]
              : q.kind === 'templates'
                ? [q.offering]
                : q.kind === 'tasks'
                  ? [q.targets ?? null]
                  : []),
          ],
        )
      ).rows;
    }
    const more = rows.length > q.limit;
    rows = rows.slice(0, q.limit);
    if (q.kind === 'tasks') {
      const installed = !!(
        await this.client.query(
          "SELECT to_regclass('zhiban_learner.personal_schedule') IS NOT NULL AS available",
        )
      ).rows[0].available;
      const schedule =
        installed && rows.length
          ? (
              await this.client.query(
                `SELECT activity_id,activity_version,enrollment_id,enrolled_at,revision,starts_at,minutes FROM zhiban_learner.personal_schedule
        WHERE tenant_id=$1 AND membership_id=$2 AND activity_id=ANY($3::uuid[])`,
                [actor.tenantId, actor.membershipId, rows.map((r) => r.id)],
              )
            ).rows
          : [];
      const quizIds = rows.filter((r) => r.type === 'QUIZ').map((r) => r.id);
      if (
        this.guard &&
        quizIds.length &&
        (await this.client.query("SELECT to_regclass('zhiban_learner.goal_links') AS installed"))
          .rows[0].installed
      ) {
        const linked = await this.client.query(
          "SELECT DISTINCT l.offering_id FROM zhiban_learner.goal_links l JOIN zhiban_academic.offerings o ON o.tenant_id=l.tenant_id AND o.id=l.offering_id WHERE l.tenant_id=$1 AND l.activity_id=ANY($2::uuid[]) AND o.status='OPEN' ORDER BY l.offering_id",
          [actor.tenantId, quizIds],
        );
        for (const { offering_id } of linked.rows) {
          const result = await new KnowledgePg(this.client, this.guard).practice(
            actor,
            offering_id,
            { type: 'PRACTICE_PATH', mode: 'STUDENT', action: 'LIST' },
            '',
            true,
          );
          for (const p of result.paths ?? []) {
            const row = rows.find((r) => r.id === p.id && r.version === p.version);
            if (row && 'summary' in p)
              row.practice = { ...p.summary, revision: p.revision, link: p.link };
          }
        }
      }
      // Only chapters with prerequisites require a second lookup. Reuse the
      // completion engine, including publication thresholds and stale versions.
      const checks = new Map<string, Awaited<ReturnType<typeof progressSnapshot>>>();
      for (const row of rows) {
        if (row.has_rule) {
          const id = String(row.offering_id);
          if (!checks.has(id)) checks.set(id, await progressSnapshot(this.client, actor, id));
          const rule = checks.get(id)!.rows.find((x) => x.activityId === row.id);
          row.blocked = !rule || rule.stale || rule.blockedBy.length > 0;
        }
        delete row.has_rule;
        const own = schedule.find(
          (p) =>
            p.activity_id === row.id &&
            p.enrollment_id === row.anchor &&
            p.enrolled_at === row.enrolled_at,
        );
        row.source = createHash('sha256')
          .update(
            JSON.stringify([
              actor.tenantId,
              actor.membershipId,
              row.anchor,
              row.enrolled_at,
              row.id,
              row.version,
            ]),
          )
          .digest('hex');
        delete row.anchor;
        delete row.enrolled_at;
        row.scheduleAvailable = installed;
        row.planRevision = own?.revision ?? null;
        row.plan = own?.starts_at
          ? {
              startsAt: Number(own.starts_at),
              minutes: own.minutes,
              version: own.activity_version,
              stale: own.activity_version !== row.version,
              conflict:
                !!row.deadline_at &&
                Number(own.starts_at) + own.minutes * 60000 >= Number(row.deadline_at),
            }
          : null;
        // Summary is descriptive only. The original course, quiz and grading services decide access on every action.
        row.device = row.device ?? null;
        row.estimatedMinutes = row.minutes ? Number(row.minutes) : null;
        row.estimateScope = row.minutes ? 'CHAPTER' : null;
        row.progress = row.changed
          ? 'VERSION_CHANGED'
          : row.draft
            ? 'DRAFT'
            : row.submitted
              ? 'SUBMITTED'
              : row.started
                ? 'STARTED'
                : 'NEW';
        row.resume =
          row.changed || row.blocked
            ? 'CHAPTER'
            : row.submitted && !row.draft
              ? 'RECEIPT'
              : 'ACTIVITY';
        row.actions = [
          row.resume,
          ...(row.published ? ['RESULT'] : []),
          ...(installed && canArrange(row) ? ['PLAN'] : []),
          ...(row.plan ? ['CANCEL'] : []),
        ];
      }
    }
    const openStudentCourses = rows.filter(
      (row) => row.mode === 'STUDENT' && row.status === 'OPEN',
    );
    if (
      q.kind === 'courses' &&
      openStudentCourses.length &&
      (await this.client.query("SELECT to_regclass('zhiban_learning.attempts') AS installed"))
        .rows[0].installed
    ) {
      const drafts = await this.client.query(
        `SELECT DISTINCT ON (t.offering_id) t.offering_id,t.activity_id
         FROM zhiban_learning.attempts t
         JOIN zhiban_learning.activities a ON a.tenant_id=t.tenant_id AND a.id=t.activity_id AND a.published_version=t.activity_version
         JOIN zhiban_academic.enrollments e ON e.tenant_id=t.tenant_id AND e.id=t.enrollment_id AND e.offering_id=t.offering_id AND e.membership_id=t.membership_id AND e.status='ACTIVE' AND e.valid_from<=$4 AND e.valid_until IS NULL AND t.started_at>=e.valid_from
         JOIN zhiban_learning.activity_versions v ON v.tenant_id=t.tenant_id AND v.activity_id=t.activity_id AND v.version=t.activity_version
         LEFT JOIN LATERAL (SELECT s.answer FROM zhiban_learning.submissions s WHERE s.tenant_id=t.tenant_id AND s.attempt_id=t.id ORDER BY s.version DESC LIMIT 1) last ON true
         WHERE t.tenant_id=$1 AND t.membership_id=$2 AND t.offering_id=ANY($3::uuid[])
           AND a.status='PUBLISHED' AND a.activity_type='TEXT_RESPONSE' AND t.revision>1 AND t.draft<>''
           AND (t.status='IN_PROGRESS' OR (v.allow_resubmit AND t.draft<>last.answer))
           AND (v.deadline_at IS NULL OR v.deadline_at>$4)
           AND NOT EXISTS (SELECT 1 FROM zhiban_learning.attempts n WHERE n.tenant_id=t.tenant_id
             AND n.activity_id=t.activity_id AND n.membership_id=t.membership_id AND n.attempt_no>t.attempt_no)
         ORDER BY t.offering_id,t.updated_at DESC,t.id DESC`,
        [actor.tenantId, actor.membershipId, openStudentCourses.map((row) => row.id), actor.now],
      );
      for (const draft of drafts.rows)
        openStudentCourses.find((r) => r.id === draft.offering_id)!.resume_activity_id =
          draft.activity_id;
    }
    return { rows, next: more ? String(rows.at(-1)!.id) : null };
  }
}

const templates = `SELECT a.id,v.id AS offering_id,v.name,v.course_name,av.title,av.prompt,av.version
 FROM visible v JOIN zhiban_learning.activities a ON a.tenant_id=$1 AND a.offering_id=v.id
 JOIN zhiban_learning.activity_versions av ON av.tenant_id=$1 AND av.activity_id=a.id AND av.version=a.published_version
 WHERE v.responsible AND v.teacher AND v.id<>$10 AND a.status='PUBLISHED' AND a.activity_type='TEXT_RESPONSE'
 AND ($6::uuid IS NULL OR a.id<$6) ORDER BY a.id DESC`;

const courses = `SELECT v.id,v.code,v.name,v.capacity,v.status,v.revision::text,v.course_id,v.course_code,v.course_version,v.course_name,v.course_description,v.term_name,
       CASE WHEN v.teacher THEN 'TEACHER' ELSE 'STUDENT' END AS mode,
       (v.teacher AND v.responsible) AS can_manage_content,
       CASE WHEN v.teacher THEN CASE WHEN v.responsible THEN 'RESPONSIBLE' ELSE 'TUTOR' END ELSE NULL END AS teacher_role,
       (SELECT count(*)::int FROM zhiban_academic.enrollments e WHERE e.tenant_id=$1 AND e.offering_id=v.id AND e.status='ACTIVE') AS enrolled_count
       FROM visible v WHERE (v.teacher OR v.student) AND ($6::uuid IS NULL OR v.id>$6) ORDER BY v.id`;

// Cursor is the activity, never the catalog page. Include no body, unpublished
// feedback, score, member identifier or research evidence in the dashboard.
// Page eligible keys before opening per-activity attempts, submissions and chapter JSON.
const studentTasks = `, eligible AS MATERIALIZED (
 SELECT a.id AS aid,a.published_version,a.activity_type,e.id AS anchor,e.valid_from AS enrolled_at,v.id,v.course_id,v.course_name,v.name
 FROM visible v
 JOIN zhiban_academic.enrollments e ON e.tenant_id=$1 AND e.offering_id=v.id AND e.membership_id=$2
   AND e.status='ACTIVE' AND e.valid_from<=$3 AND e.valid_until IS NULL
 JOIN zhiban_learning.activities a ON a.tenant_id=$1 AND a.offering_id=v.id
 WHERE v.student AND NOT v.teacher AND a.activity_type IN ('TEXT_RESPONSE','QUIZ') AND a.status='PUBLISHED'
   AND ($10::uuid[] IS NULL OR a.id=ANY($10::uuid[]))
   AND ($6::uuid IS NULL OR a.id>$6) ORDER BY a.id LIMIT $9
 ) SELECT v.aid AS id,v.activity_type AS type,v.anchor,v.enrolled_at,v.id AS offering_id,v.course_id,v.course_name,v.name,
  av.title,v.published_version AS version,av.deadline_at,
  (av.deadline_at IS NOT NULL AND av.deadline_at <= $3) AS expired,
  ch.chapter,ch.minutes,ch.objective,ch.device,coalesce(ch.reteaching,false) AS reteaching,coalesce(ch.has_rule,false) AS has_rule,
  (last.id IS NOT NULL AND t.id IS NULL) AS changed,
  (t.id IS NOT NULL) AS started,
  coalesce(t.revision>1 AND ((v.activity_type='QUIZ' AND t.status='IN_PROGRESS') OR t.draft<>'') AND
    (t.status='IN_PROGRESS' OR (av.allow_resubmit AND t.draft<>s.answer)),false) AS draft,
  t.updated_at, s.version AS submitted, (p.id IS NOT NULL) AS published,
  coalesce(p.feedback<>'',false) AS feedback,av.allow_resubmit
 FROM eligible v
 JOIN zhiban_learning.activity_versions av ON av.tenant_id=$1 AND av.activity_id=v.aid AND av.version=v.published_version
 LEFT JOIN LATERAL (SELECT id FROM zhiban_learning.attempts
   WHERE tenant_id=$1 AND offering_id=v.id AND activity_id=v.aid AND membership_id=$2
   ORDER BY attempt_no DESC LIMIT 1) last ON true
 LEFT JOIN zhiban_learning.attempts t ON t.tenant_id=$1 AND t.id=last.id
   AND t.activity_version=v.published_version AND t.enrollment_id=v.anchor AND t.started_at>=v.enrolled_at
 LEFT JOIN LATERAL (SELECT id,version,answer FROM zhiban_learning.submissions
   WHERE tenant_id=$1 AND attempt_id=t.id ORDER BY version DESC LIMIT 1) s ON true
 LEFT JOIN LATERAL (SELECT id,feedback FROM zhiban_assessment.publications
   WHERE tenant_id=$1 AND submission_id=s.id ORDER BY version DESC LIMIT 1) p ON true
 LEFT JOIN LATERAL (SELECT chapter->>'title' AS chapter,chapter#>>'{studyPlan,minutes}' AS minutes,
   chapter#>>'{studyPlan,objective}' AS objective,chapter#>>'{studyPlan,device}' AS device,
   (chapter#>>'{studyPlan,reteaching,activityId}'=v.aid::text AND chapter#>>'{studyPlan,reteaching,version}'=v.published_version::text) AS reteaching,
   unit ? 'progress' AS has_rule
   FROM zhiban_curriculum.outlines o CROSS JOIN LATERAL jsonb_array_elements(o.published) chapter
   CROSS JOIN LATERAL jsonb_array_elements(chapter->'units') unit
   WHERE o.tenant_id=$1 AND o.offering_id=v.id AND unit->>'kind'='ACTIVITY' AND unit->>'target'=v.aid::text
   ORDER BY (unit ? 'progress') DESC LIMIT 1) ch ON true
 ORDER BY v.aid`;

// Same latest submission per attempt and TODO predicate as the assessment
// queue. Drill-down always goes through the queue's teacher authorization.
const pendingSubmissions = `FROM zhiban_learning.submissions s
 JOIN zhiban_learning.attempts t ON t.tenant_id=s.tenant_id AND t.id=s.attempt_id
 LEFT JOIN zhiban_assessment.grades g ON g.tenant_id=s.tenant_id AND g.submission_id=s.id
 WHERE t.tenant_id=$1 AND t.offering_id=v.id AND coalesce(g.published_version,0)=0
 AND NOT EXISTS(SELECT 1 FROM zhiban_learning.quiz_definitions q WHERE q.tenant_id=t.tenant_id AND q.activity_id=t.activity_id AND q.mode='PRACTICE')
 AND NOT EXISTS(SELECT 1 FROM zhiban_learning.submissions n WHERE n.tenant_id=s.tenant_id AND n.attempt_id=s.attempt_id AND n.version>s.version)`;
const teachingWork = `SELECT v.id,v.course_id,v.course_name,v.name,
 (SELECT count(*)::int ${pendingSubmissions}) AS pending
 FROM visible v WHERE v.teacher AND ($6::uuid IS NULL OR v.id>$6) ORDER BY v.id`;

// Load individual items only on explicit request. No roster IDs, answer text,
// private grades or profile details are needed to open an exact submission.
const teachingReviews = `SELECT v.id AS offering_id,v.course_id,v.course_name,v.name,
 todo.id,todo.submitted_at,todo.version AS submitted,av.title,p.display_name AS student_name
 FROM visible v
 CROSS JOIN LATERAL (SELECT s.id,s.submitted_at,s.version,t.activity_id,t.activity_version,t.membership_id
   ${pendingSubmissions} AND ($6::uuid IS NULL OR s.id<$6)) todo
 JOIN zhiban_learning.activity_versions av ON av.tenant_id=$1 AND av.activity_id=todo.activity_id AND av.version=todo.activity_version
 LEFT JOIN zhiban_academic.people p ON p.tenant_id=$1 AND p.membership_id=todo.membership_id
 WHERE v.teacher ORDER BY todo.id DESC`;
