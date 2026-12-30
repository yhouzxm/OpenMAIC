import type { PoolClient, QueryResultRow } from 'pg';
import type { AcademicActor } from '../../../domain/academic/model';
import { pblDigest } from '../../../domain/pbl/model';
import {
  localDay,
  readings,
  windowMs,
  availability,
  momentStage,
  nextStep,
  type Sample,
} from '../../../domain/pbl/moments';

// Only called after checking current group membership. Never include these rows in teacher support.
export async function personalMoments(
  c: PoolClient,
  a: AcademicActor,
  o: string,
  g: QueryResultRow,
  enrollment: string,
) {
  const args = [a.tenantId, o, g.id, a.membershipId, enrollment, String(g.membership_revision)];
  const {
    rows: [clock],
  } = await c.query(
    `SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now,
 (SELECT max(e.version)::text FROM zhiban_pbl.evaluations e JOIN zhiban_pbl.submissions s
 ON s.tenant_id=e.tenant_id AND s.id=e.submission_id WHERE s.tenant_id=$1 AND s.group_id=$2 AND s.id=$3 AND s.membership_revision=$4) AS feedback`,
    [a.tenantId, g.id, g.latest_submission_id, g.membership_revision],
  );
  const now = Number(clock.now);
  const stage = momentStage(
    String(g.work_revision),
    g.submitted_work_revision == null ? null : String(g.submitted_work_revision),
    !!clock.feedback,
  );
  const { rows: events } = await c.query(
    `SELECT id,created_at,facts FROM zhiban_pbl.events
 WHERE tenant_id=$1 AND offering_id=$2 AND group_id=$3 AND actor_id=$4 AND action='LEARNING_MOMENT'
 AND facts->>'enrollmentId'=$5 AND facts->>'membershipRevision'=$6 AND created_at>=$7
 ORDER BY created_at DESC,id DESC LIMIT 186`,
    [...args, now - 30 * 86400000],
  );
  const samples = events.map((e) => ({
    id: e.id,
    at: Number(e.created_at),
    stage: e.facts.stage,
    decision: e.facts.decision,
    ratings: e.facts.ratings,
    work: e.facts.workRevision,
  })) as Sample[];
  const { rows: activity } = await c.query(
    `SELECT to_char(to_timestamp(t/1000.0) AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,
 count(*) FILTER(WHERE kind='EDIT')::int AS edits,count(*) FILTER(WHERE kind='REQUEST_SUPPORT')::int AS requests,
 count(*) FILTER(WHERE kind='SUBMIT')::int AS submitted FROM (
 SELECT created_at AS t,'EDIT' AS kind FROM zhiban_pbl.revisions WHERE tenant_id=$1 AND group_id=$3 AND author_id=$4 AND membership_revision=$6::bigint AND work_revision>1
 UNION ALL SELECT created_at,action FROM zhiban_pbl.events WHERE tenant_id=$1 AND offering_id=$2 AND group_id=$3 AND actor_id=$4 AND action='REQUEST_SUPPORT' AND facts->>'enrollmentId'=$5 AND facts->>'membershipRevision'=$6::text
 UNION ALL SELECT submitted_at,'SUBMIT' FROM zhiban_pbl.submissions WHERE tenant_id=$1 AND offering_id=$2 AND group_id=$3 AND membership_revision=$6::bigint AND members @> jsonb_build_array(jsonb_build_object('membershipId',$4::text,'enrollmentId',$5::text))
 ) facts WHERE t BETWEEN $7 AND $8 GROUP BY day ORDER BY day`,
    [...args, now - 30 * 86400000, now],
  );
  const work = String(g.work_revision);
  const rows = readings(samples, stage, now, work);
  const status = availability(samples, stage, now, work);
  const prompt = status === 'ACTIVE' ? rows.find((r) => r.stage === stage) : null;
  return {
    stage,
    day: localDay(now),
    rows,
    activity,
    version: String(g.project_version),
    status,
    remainingMs: prompt
      ? Math.min(prompt.at + windowMs - now, 86400000 - ((now + 28800000) % 86400000))
      : 0,
    token: pblDigest([
      ...args,
      g.project_version,
      g.work_revision,
      g.latest_submission_id,
      clock.feedback,
      stage,
      localDay(now),
      prompt?.id ?? null,
    ]),
    next: nextStep(rows),
  };
}
