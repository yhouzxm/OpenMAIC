import { personalMoments } from './moments';
import {
  recovery,
  recoveryChange,
  recoveryRounds,
  strategies,
  type RecoveryHistory,
} from '../../../domain/pbl/recovery';
import {
  supportRouting,
  type SupportHistory,
  type SupportPolicy,
} from '../../../domain/pbl/support-routing';
import { v7 } from 'uuid';
import type { PoolClient, QueryResultRow } from 'pg';
import { requireAcademic, type AcademicActor } from '../../../domain/academic/model';
import { pblDigest } from '../../../domain/pbl/model';
import type { SupportCommand } from '../../../domain/pbl/support';
import { LearningPgTransaction } from '../../learning/postgres/transaction';

type Row = QueryResultRow;
/** Personal support uses the existing append-only PBL event journal and command receipts. */
export class PblSupportPg {
  constructor(private readonly c: PoolClient) {}
  private async rows(sql: string, values: unknown[]) {
    return (await this.c.query(sql, values)).rows;
  }
  private async policy(tenant: string, group: string): Promise<SupportPolicy> {
    const rows = await this.rows(
      "SELECT facts FROM zhiban_pbl.events WHERE tenant_id=$1 AND group_id=$2 AND action='SET_SUPPORT_POLICY' ORDER BY id DESC LIMIT 1",
      [tenant, group],
    );
    return rows[0]?.facts.policy ?? { revision: '0', enabled: false, stuckThreshold: 2 };
  }
  private async classTrend(a: AcademicActor, offering: string) {
    const [clock] = await this.rows(
      'SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS n',
      [],
    );
    const asOf = Number(clock.n);
    const rows = await this.rows(
      `SELECT to_char(to_timestamp(created_at/1000.0) AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,
      count(*) FILTER (WHERE action='REQUEST_SUPPORT')::int AS requests,
      count(*) FILTER (WHERE action='REQUEST_SUPPORT' AND facts->>'category' IN ('KNOWLEDGE','METHOD','REQUIREMENTS'))::int AS learning,
      count(*) FILTER (WHERE action='REQUEST_SUPPORT' AND facts->>'category'='TIME')::int AS timing,
      count(*) FILTER (WHERE action='REQUEST_SUPPORT' AND facts->>'category'='TEAM')::int AS team,
      count(*) FILTER (WHERE action='REQUEST_SUPPORT' AND facts->>'category' IN ('TOOLS','RESOURCES'))::int AS tools,
      count(*) FILTER (WHERE action='CHECK_SUPPORT' AND facts->>'outcome'='STUCK')::int AS stuck,
      count(*) FILTER (WHERE action='LATE_WORK')::int AS late,
      count(*) FILTER (WHERE action='CHECK_SUPPORT' AND facts->>'outcome'='RESUMED')::int AS resumed,
      count(*) FILTER (WHERE action='REVIEW_SUPPORT' AND facts->>'outcome'='CONFIRMED')::int AS reviewed
      FROM (
        SELECT created_at,action,facts FROM zhiban_pbl.events WHERE tenant_id=$1 AND offering_id=$2 AND created_at BETWEEN $3 AND $4
          AND action IN ('REQUEST_SUPPORT','CHECK_SUPPORT','REVIEW_SUPPORT')
        UNION ALL
        SELECT s.submitted_at,'LATE_WORK',NULL::jsonb
        FROM zhiban_pbl.submissions s JOIN zhiban_pbl.versions v
          ON v.tenant_id=s.tenant_id AND v.project_id=s.project_id AND v.version=s.project_version
        WHERE s.tenant_id=$1 AND s.offering_id=$2 AND s.submitted_at BETWEEN $3 AND $4
          AND v.deadline_at IS NOT NULL AND s.submitted_at>v.deadline_at
      ) events GROUP BY day ORDER BY day`,
      [a.tenantId, offering, asOf - 30 * 86400000, asOf],
    );
    return { asOf, days: 30, rows };
  }
  async read(
    a: AcademicActor,
    o: string,
    group: Row,
    teacher: boolean,
    enrollment: string | null,
    after: string | null,
    selectedRequest: string | null = null,
  ) {
    const rows = await this.rows(
      `SELECT e.id,e.actor_id,e.created_at::text,e.facts,
      p.display_name,
      (SELECT count(*)::int FROM zhiban_pbl.events h WHERE h.tenant_id=e.tenant_id AND h.group_id=e.group_id AND h.action IN ('REPLY_SUPPORT','CHECK_SUPPORT','REVIEW_SUPPORT','CHOOSE_SUPPORT','SET_SUPPORT_ROUTE','RECOVERY_STEP') AND h.facts->>'request'=e.id::text) AS changes,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',h.id,'action',h.action,'at',h.created_at::text,'message',h.facts->>'message','outcome',h.facts->>'outcome','minutes',h.facts->'minutes','reviewedSubmission',h.facts->>'reviewedSubmission','confidence',h.facts->>'confidence','choice',h.facts->>'choice','route',h.facts->>'route','actor',h.actor_id,'move',h.facts->>'move','category',h.facts->>'category','offer',h.facts->'offer','offerRef',h.facts->>'offerRef','workRevision',h.facts->>'workRevision','policyRevision',h.facts->>'policyRevision') ORDER BY h.id)
        FROM zhiban_pbl.events h WHERE h.tenant_id=e.tenant_id AND h.group_id=e.group_id AND h.action IN ('REPLY_SUPPORT','CHECK_SUPPORT','REVIEW_SUPPORT','CHOOSE_SUPPORT','SET_SUPPORT_ROUTE','RECOVERY_STEP') AND h.facts->>'request'=e.id::text),'[]') AS history,
      (SELECT jsonb_agg(jsonb_build_object('id',j.id,'at',j.created_at::text,'requested',j.facts->'requested','summary',j.facts->'summary','offer',j.facts->>'offerRef','task',j.facts->>'task') ORDER BY j.id)
        FROM zhiban_pbl.events j WHERE j.tenant_id=e.tenant_id AND j.group_id=e.group_id AND j.actor_id=e.actor_id AND j.action='RECOVERY_GUIDE' AND j.facts->>'request'=e.id::text) AS guides,
      (SELECT jsonb_build_object('id',j.id,'at',j.created_at::text,'level',j.facts->>'level','task',j.facts->>'task')
        FROM zhiban_pbl.events j WHERE j.tenant_id=e.tenant_id AND j.group_id=e.group_id AND j.actor_id=e.actor_id AND j.action='PROJECT_STEP' AND j.facts->>'action'='TRANSFER' AND j.facts->>'membershipRevision'=e.facts->>'membershipRevision' AND j.created_at>e.created_at AND j.facts->>'task'=e.facts#>>'{taskRef,task}' ORDER BY j.id DESC LIMIT 1) AS transfer,
      (SELECT jsonb_build_object('work',newer.work_revision::text,'at',newer.created_at::text,'bySelf',newer.author_id=e.actor_id,'changed',newer.source_digest<>older.source_digest,
         'taskChanged',CASE WHEN e.facts#>>'{taskRef,task}' IS NOT NULL THEN (older.work->'answers'->(e.facts#>>'{taskRef,task}')) IS DISTINCT FROM (newer.work->'answers'->(e.facts#>>'{taskRef,task}')) END)
       FROM zhiban_pbl.revisions older JOIN zhiban_pbl.revisions newer USING(tenant_id,group_id,membership_revision)
       WHERE older.tenant_id=e.tenant_id AND older.group_id=e.group_id AND older.work_revision=(e.facts->>'workRevision')::bigint AND older.membership_revision::text=e.facts->>'membershipRevision'
       AND newer.work_revision>older.work_revision AND newer.created_at>=e.created_at ORDER BY newer.work_revision DESC LIMIT 1) AS comparison,
      (SELECT jsonb_agg(jsonb_build_object('id',s.id,'version',s.version::text,'at',s.submitted_at::text,'work',s.work_revision::text) ORDER BY s.submitted_at,s.id)
        FROM zhiban_pbl.submissions s WHERE s.tenant_id=e.tenant_id AND s.group_id=e.group_id AND s.submitted_at>e.created_at AND (e.facts->>'membershipRevision' IS NULL OR s.membership_revision::text=e.facts->>'membershipRevision')
        AND s.members @> jsonb_build_array(jsonb_build_object('membershipId',e.actor_id::text,'enrollmentId',e.facts->>'enrollmentId'))) AS works
      FROM zhiban_pbl.events e LEFT JOIN zhiban_academic.people p ON p.tenant_id=e.tenant_id AND p.membership_id=e.actor_id
      WHERE e.tenant_id=$1 AND e.offering_id=$2 AND e.group_id=$3 AND e.action='REQUEST_SUPPORT'
      AND ($4 OR (e.actor_id=$5 AND e.facts->>'enrollmentId'=$6)) AND ($7::uuid IS NULL OR e.id<$7) AND ($8::uuid IS NULL OR e.id=$8)
      ORDER BY e.id DESC LIMIT 21`,
      [a.tenantId, o, group.id, teacher, a.membershipId, enrollment, after, selectedRequest],
    );
    const policy = await this.policy(a.tenantId, group.id);
    const [table] = await this.rows("SELECT to_regclass('zhiban_tutor.policies') AS name", []);
    const channels = table.name
      ? (
          await this.rows(
            "SELECT enabled,coalesce((to_jsonb(p)->>'peer_enabled')::boolean,false) AS peer FROM zhiban_tutor.policies p WHERE tenant_id=$1 AND offering_id=$2",
            [a.tenantId, o],
          )
        )[0]
      : null;
    if (selectedRequest) requireAcademic(rows.length === 1, 'NOT_FOUND');
    return {
      policy,
      strategies,
      classTrend: teacher ? await this.classTrend(a, o) : null,
      channels: { tutor: !!channels?.enabled, peer: !!channels?.enabled && !!channels.peer },
      rows: rows.slice(0, 20).map(({ works, ...r }) => {
        const latest = works?.at(-1);
        return {
          subsequent: latest ? { id: latest.id, version: latest.version, at: latest.at } : null,
          rounds: recoveryRounds(r.facts, r.created_at, r.history, works ?? []),
          ...r,
          revision: String(1 + r.changes),
          routing: supportRouting(r.facts, r.history, policy),
          recovery: recovery(r.facts, r.history),
        };
      }),
      next: rows.length > 20 ? rows[19].id : null,
    };
  }
  async execute(a: AcademicActor, o: string, command: SupportCommand, key: string) {
    const intervention = command.type === 'RECOVERY_STEP';
    const advising = intervention && ['OFFER', 'STOP'].includes(command.move);
    const access = await new LearningPgTransaction(this.c).access(
      a,
      o,
      advising ||
        ['REPLY_SUPPORT', 'REVIEW_SUPPORT', 'SET_SUPPORT_POLICY', 'SET_SUPPORT_ROUTE'].includes(
          command.type,
        )
        ? 'TEACHER'
        : 'STUDENT',
    );
    const t = a.tenantId;
    await this.c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`pbl:${t}:${key}`]);
    // Match existing project -> group lock order so support and collaborative edits serialize.
    const [anchor] = await this.rows(
      'SELECT project_id FROM zhiban_pbl.groups WHERE tenant_id=$1 AND offering_id=$2 AND id=$3',
      [t, o, command.id],
    );
    requireAcademic(anchor, 'NOT_FOUND');
    await this.c.query(
      'SELECT id FROM zhiban_pbl.projects WHERE tenant_id=$1 AND id=$2 FOR SHARE',
      [t, anchor.project_id],
    );
    const [g] = await this.rows(
      'SELECT * FROM zhiban_pbl.groups WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 FOR UPDATE',
      [t, o, command.id],
    );
    requireAcademic(g, 'NOT_FOUND');
    let request: Row | undefined;
    if (
      command.type !== 'LEARNING_MOMENT' &&
      command.type !== 'REQUEST_SUPPORT' &&
      command.type !== 'SET_SUPPORT_POLICY'
    ) {
      [request] = await this.rows(
        "SELECT * FROM zhiban_pbl.events WHERE tenant_id=$1 AND offering_id=$2 AND group_id=$3 AND id=$4 AND action='REQUEST_SUPPORT'",
        [t, o, g.id, command.request],
      );
      requireAcademic(request, 'NOT_FOUND');
    }
    if (
      (intervention && !advising) ||
      command.type === 'LEARNING_MOMENT' ||
      command.type === 'REQUEST_SUPPORT' ||
      command.type === 'CHECK_SUPPORT' ||
      command.type === 'CHOOSE_SUPPORT'
    ) {
      const [member] = await this.rows(
        'SELECT 1 FROM zhiban_pbl.members m JOIN zhiban_academic.enrollments e ON e.tenant_id=m.tenant_id AND e.id=m.enrollment_id WHERE m.tenant_id=$1 AND m.group_id=$2 AND m.membership_id=$3 AND m.enrollment_id=$4 AND m.active AND m.joined_at>=e.valid_from',
        [t, g.id, a.membershipId, access.enrollmentId],
      );
      requireAcademic(member, 'FORBIDDEN');
      if (request)
        requireAcademic(
          request.actor_id === a.membershipId && request.facts.enrollmentId === access.enrollmentId,
          'FORBIDDEN',
        );
    }
    const digest = pblDigest([o, command]);
    const [prior] = await this.rows(
      'SELECT * FROM zhiban_pbl.commands WHERE tenant_id=$1 AND command_key=$2',
      [t, key],
    );
    if (prior) {
      requireAcademic(
        prior.actor_id === a.membershipId &&
          prior.offering_id === o &&
          prior.payload_digest === digest,
        'CONFLICT',
      );
      return prior.result;
    }
    requireAcademic(access.offering.status === 'OPEN', 'INVALID_STATE');
    const id = v7();
    let facts: Record<string, unknown>;
    if (command.type === 'LEARNING_MOMENT') {
      const m = await personalMoments(this.c, a, o, g, String(access.enrollmentId));
      requireAcademic(
        m.token === command.token &&
          ((m.status === 'OPEN' && command.decision !== 'ANSWER') ||
            (m.status === 'ACTIVE' && command.decision !== 'BEGIN')),
        'CONFLICT',
      );
      const [project] = await this.rows(
        'SELECT state FROM zhiban_pbl.projects WHERE tenant_id=$1 AND id=$2',
        [t, g.project_id],
      );
      requireAcademic(project?.state === 'OPEN', 'INVALID_STATE');
      facts = {
        edition: 1,
        prompt: m.status === 'ACTIVE' ? m.rows.find((r) => r.stage === m.stage)?.id : null,
        stage: m.stage,
        decision: command.decision,
        ratings: command.ratings,
        enrollmentId: access.enrollmentId,
        membershipRevision: String(g.membership_revision),
        projectVersion: m.version,
        workRevision: String(g.work_revision),
        submission: g.latest_submission_id,
      };
    } else if (command.type === 'SET_SUPPORT_POLICY') {
      const policy = await this.policy(t, g.id);
      requireAcademic(policy.revision === command.revision, 'CONFLICT');
      facts = {
        policy: {
          enabled: command.enabled,
          stuckThreshold: command.stuckThreshold,
          revision: String(BigInt(policy.revision) + BigInt(1)),
        },
      };
    } else if (command.type === 'REQUEST_SUPPORT') {
      const [v] = await this.rows(
        'SELECT design FROM zhiban_pbl.versions WHERE tenant_id=$1 AND project_id=$2 AND version=$3',
        [t, g.project_id, g.project_version],
      );
      requireAcademic(v?.design.milestones.some((m: { id: string }) => m.id === command.milestone));
      // One unresolved request per learner and milestone, including retries with different keys.
      const open = await this.rows(
        `SELECT 1 FROM zhiban_pbl.events e WHERE e.tenant_id=$1 AND e.group_id=$2 AND e.actor_id=$3 AND e.action='REQUEST_SUPPORT'
        AND e.facts->>'enrollmentId'=$4 AND e.facts->>'milestone'=$5 AND NOT EXISTS
        (SELECT 1 FROM zhiban_pbl.events h WHERE h.tenant_id=e.tenant_id AND h.group_id=e.group_id AND h.action='CHECK_SUPPORT' AND h.facts->>'request'=e.id::text AND h.facts->>'outcome'='RESUMED') LIMIT 1`,
        [t, g.id, a.membershipId, access.enrollmentId, command.milestone],
      );
      requireAcademic(!open.length, 'CONFLICT');
      // Link only the learner's own task evidence in this cohort and milestone.
      // Never bring group notes, private transfer content or conversations into support.
      const stage = v.design.milestones.find((m: { id: string }) => m.id === command.milestone);
      const [link] = await this.rows(
        `SELECT id, facts->>'task' AS task, facts->>'action' AS action,
          facts->>'strategy' AS strategy, facts->>'workRevision' AS "workRevision",facts->>'level' AS level
         FROM zhiban_pbl.events WHERE tenant_id=$1 AND offering_id=$2 AND group_id=$3 AND actor_id=$4
          AND action='PROJECT_STEP' AND facts->>'membershipRevision'=$5 AND facts->>'projectVersion'=$6
          AND facts->>'task'=ANY($7::text[]) AND facts->>'action' IN ('CLAIM','HANDOFF','OBJECT','ADD','ACCEPT')
          ORDER BY (facts->>'revision')::bigint DESC LIMIT 1`,
        [
          t,
          o,
          g.id,
          a.membershipId,
          g.membership_revision,
          g.project_version,
          stage.microtasks.map((m: { id: string }) => m.id),
        ],
      );
      facts = {
        ...command,
        ...(link ? { taskRef: link } : {}),
        membershipRevision: String(g.membership_revision),
        enrollmentId: access.enrollmentId,
        baseline:
          (
            await this.rows(
              `SELECT id FROM zhiban_pbl.submissions WHERE tenant_id=$1 AND group_id=$2 AND id=$3 AND members @> $4::jsonb`,
              [
                t,
                g.id,
                g.latest_submission_id,
                JSON.stringify([
                  { membershipId: a.membershipId, enrollmentId: access.enrollmentId },
                ]),
              ],
            )
          )[0]?.id ?? null,
        workRevision: String(g.work_revision),
        projectVersion: String(g.project_version),
      };
    } else {
      const changes = await this.rows(
        "SELECT id,action,created_at,facts FROM zhiban_pbl.events WHERE tenant_id=$1 AND group_id=$2 AND action IN ('REPLY_SUPPORT','CHECK_SUPPORT','REVIEW_SUPPORT','CHOOSE_SUPPORT','SET_SUPPORT_ROUTE','RECOVERY_STEP') AND facts->>'request'=$3 ORDER BY id",
        [t, g.id, command.request],
      );
      requireAcademic(command.revision === String(1 + changes.length), 'CONFLICT');
      const policy = await this.policy(t, g.id);
      const routing = supportRouting(
        request!.facts,
        changes.map((h) => ({
          ...h.facts,
          id: h.id,
          action: h.action,
          at: '',
        })) as SupportHistory[],
        policy,
      );
      if (command.type === 'REPLY_SUPPORT')
        requireAcademic(
          !routing.resolved && (!routing.resumed || routing.route === 'TEACHER'),
          'INVALID_STATE',
        );
      if (command.type === 'CHECK_SUPPORT')
        requireAcademic(
          changes.some(
            (h) =>
              (h.action === 'RECOVERY_STEP' && h.facts.move === 'ADOPT') ||
              h.action === 'REPLY_SUPPORT' ||
              (h.action === 'CHOOSE_SUPPORT' && h.facts.choice === 'ACCEPT'),
          ),
          'INVALID_STATE',
        );
      if (command.type === 'CHOOSE_SUPPORT' || command.type === 'SET_SUPPORT_ROUTE')
        requireAcademic(command.policyRevision === policy.revision, 'CONFLICT');
      if (command.type === 'CHOOSE_SUPPORT')
        requireAcademic(command.expectedRoute === routing.route, 'CONFLICT');
      facts = { ...command };
      if (command.type === 'CHOOSE_SUPPORT' && command.choice === 'TEACHER')
        facts.workRevision = String(g.work_revision);
      if (intervention) {
        requireAcademic(
          !request!.facts.membershipRevision ||
            String(g.membership_revision) === request!.facts.membershipRevision,
          'CONFLICT',
        );
        const state = recovery(
          request!.facts,
          changes.map((h) => ({ ...h.facts, id: h.id, action: h.action })) as RecoveryHistory[],
        );
        Object.assign(facts, recoveryChange(command, state, id), {
          workRevision: String(g.work_revision),
          membershipRevision: String(g.membership_revision),
        });
      }
      if (command.type === 'SET_SUPPORT_ROUTE') requireAcademic(!routing.resolved, 'INVALID_STATE');
      if (command.type === 'CHOOSE_SUPPORT' && command.choice === 'ACCEPT') {
        requireAcademic(routing.route !== 'NONE', 'INVALID_STATE');
        if (routing.route !== 'TEACHER') {
          const [channel] = await this.rows(
            "SELECT enabled,coalesce((to_jsonb(p)->>'peer_enabled')::boolean,false) AS peer FROM zhiban_tutor.policies p WHERE tenant_id=$1 AND offering_id=$2 FOR SHARE",
            [t, o],
          );
          requireAcademic(
            channel?.enabled && (routing.route !== 'PEER' || channel.peer),
            'UNAVAILABLE',
          );
        }
      }
      if (command.type === 'CHOOSE_SUPPORT' || command.type === 'SET_SUPPORT_ROUTE') {
        facts.policyRevision = policy.revision;
        facts.basis = {
          route: routing.route,
          reasons: routing.reasons,
          revision: command.revision,
        };
        if (command.type === 'SET_SUPPORT_ROUTE') facts.actor = a.membershipId;
      }
      if (command.type === 'REVIEW_SUPPORT') {
        const last = changes
          .filter(
            (h) =>
              ['OFFER', 'ADOPT', 'CORRECT', 'PAUSE', 'STOP'].includes(h.facts.move) ||
              (h.action === 'CHOOSE_SUPPORT' && h.facts.choice === 'TEACHER'),
          )
          .at(-1);
        const [submission] = await this.rows(
          `SELECT id,work_revision FROM zhiban_pbl.submissions WHERE tenant_id=$1 AND group_id=$2 AND submitted_at>$3 AND ($5::text IS NULL OR membership_revision::text=$5)
          AND members @> $4::jsonb ORDER BY id DESC LIMIT 1`,
          [
            t,
            g.id,
            last?.created_at ?? request!.created_at,
            JSON.stringify([
              { membershipId: request!.actor_id, enrollmentId: request!.facts.enrollmentId },
            ]),
            request!.facts.membershipRevision ?? null,
          ],
        );
        requireAcademic(submission, 'INVALID_STATE');
        requireAcademic(
          (!last || command.submission) &&
            BigInt(submission.work_revision) >
              BigInt(last?.facts.workRevision ?? request!.facts.workRevision ?? 0),
          'INVALID_STATE',
        );
        if (command.submission) requireAcademic(command.submission === submission.id, 'CONFLICT');
        facts.reviewedSubmission = submission.id;
      }
    }
    const result = {
      id,
      request:
        command.type === 'SET_SUPPORT_POLICY' || command.type === 'LEARNING_MOMENT'
          ? null
          : command.type === 'REQUEST_SUPPORT'
            ? id
            : command.request,
    };
    const now = (
      await this.rows('SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS n', [])
    )[0].n;
    await this.c.query('INSERT INTO zhiban_pbl.events VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
      t,
      id,
      o,
      g.project_id,
      g.id,
      a.membershipId,
      command.type,
      JSON.stringify(facts),
      now,
    ]);
    await this.c.query('INSERT INTO zhiban_pbl.commands VALUES($1,$2,$3,$4,$5,$6,$7)', [
      t,
      key,
      o,
      a.membershipId,
      digest,
      JSON.stringify(result),
      now,
    ]);
    return result;
  }
}
