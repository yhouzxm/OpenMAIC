import type { PoolClient } from 'pg';
import { requireAcademic, type AcademicActor } from '@/lib/zhiban/domain/academic/model';
import type { Moment } from '@/lib/zhiban/domain/pbl/moments';
import { flowClassroomGuard } from '../../flow/postgres/guards';
import { requireProgress } from '../../curriculum/postgres/progress';
import { activityMoment, type ContextSource } from './activity-moment';

// The bridge connection owns the resource locks; never send slide data to the learner store.
export async function publishedContexts(
  c: PoolClient,
  guard: PoolClient,
  tenant: string,
  offering: string,
) {
  const args = [tenant, offering];
  const outline = (
    await c.query(
      'SELECT published FROM zhiban_curriculum.outlines WHERE tenant_id=$1 AND offering_id=$2 FOR SHARE',
      args,
    )
  ).rows[0];
  const units: { id: string; title: string; kind: string; target: string }[] = (
    outline?.published ?? []
  ).flatMap((ch: { units: unknown[] }) => ch.units);
  const ids = units.filter((u) => u.kind === 'LECTURE').map((u) => u.target);
  const pins = ids.length
    ? (
        await guard.query(
          `SELECT r.id,p.publication_no AS version,p.id AS publication,
      CASE WHEN r.policy_version='content-interactive-offline-v1' THEN 'INTERACTIVE' ELSE 'LECTURE' END AS source
    FROM zhiban_content.resources r
    JOIN zhiban_content.publications p ON p.tenant_id=r.tenant_id AND p.resource_id=r.id AND p.id=r.active_publication_id AND p.offering_id=r.offering_id
    JOIN zhiban_bridge.resource_slots s ON s.tenant_id=p.tenant_id AND s.slot_id=p.bridge_slot_id AND s.active_generation_id=p.bridge_generation_id
    JOIN zhiban_bridge.resource_generations g ON g.tenant_id=s.tenant_id AND g.slot_id=s.slot_id AND g.generation_id=s.active_generation_id
    WHERE r.tenant_id=$1 AND r.offering_id=$2 AND r.id=ANY($3::uuid[]) AND r.state='PUBLISHED'
    AND s.state='ENABLED' AND g.state='ACTIVE'
    AND NOT EXISTS(SELECT 1 FROM zhiban_content.operations o WHERE o.tenant_id=r.tenant_id AND o.resource_id=r.id AND o.state IN ('RESERVED','OUTCOME_UNKNOWN'))
    ORDER BY r.id FOR SHARE OF r,s`,
          [...args, ids],
        )
      ).rows
    : [];
  return {
    pins,
    units,
    activities: units.filter((u) => u.kind === 'ACTIVITY').map((u) => u.target),
  };
}

export async function contextMoment(
  c: PoolClient,
  guard: PoolClient,
  actor: AcademicActor,
  x: { offering: string; activity: string; version: number; sampling: Moment | null },
  source: ContextSource,
  enrollment: string,
) {
  const { tenantId: t, membershipId: m } = actor;
  const { offering: o, activity: id, version: v } = x;
  const [e] = (
    await c.query(
      `SELECT valid_from FROM zhiban_academic.enrollments
    WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND membership_id=$4 AND status='ACTIVE'
    AND valid_until IS NULL AND valid_from<=$5 FOR SHARE`,
      [t, o, enrollment, m, actor.now],
    )
  ).rows;
  requireAcademic(e, 'FORBIDDEN');
  const { entered } = await activeContext(c, guard, actor, x, source, e.valid_from);
  return activityMoment(c, [t, o, id, v, enrollment, e.valid_from, m], x.sampling, {
    source,
    entered,
  });
}

// Both student flows require the same live version and classroom gates.
// Looking up a support subject must never read, begin or answer a private sample.
export async function activeContext(
  c: PoolClient,
  guard: PoolClient,
  actor: AcademicActor,
  x: { offering: string; activity: string; version: number },
  source: ContextSource,
  enrolledAt: string,
) {
  const { tenantId: t, membershipId: m } = actor;
  const { offering: o, activity: id, version: v } = x;
  const { pins, activities, units } = await publishedContexts(c, guard, t, o);
  let entered = true;
  let target = id;
  let session: string | undefined;
  if (source === 'CLASSROOM') {
    const [task] = (
      await c.query(
        `SELECT d.kind,d.target_id,d.session_id,s.closes_at
      FROM zhiban_classroom.dispatches d JOIN zhiban_classroom.sessions s
      ON s.tenant_id=d.tenant_id AND s.id=d.session_id AND s.offering_id=d.offering_id
      WHERE d.tenant_id=$1 AND d.offering_id=$2 AND d.id=$3 AND d.target_version=$4
      AND d.state='ACTIVE' AND s.state='PUBLISHED' AND (s.opens_at IS NULL OR s.opens_at<=$5)
      AND (s.closes_at IS NULL OR s.closes_at>$5) FOR SHARE OF d,s`,
        [t, o, id, String(v), actor.now],
      )
    ).rows;
    requireAcademic(task, 'CONFLICT');
    session = task.session_id;
    target = task.target_id;
    await flowClassroomGuard(c, actor, task.session_id, 'ENTER_TASK', id);
    if (task.kind === 'LECTURE') {
      requireAcademic(
        pins.some((p) => p.id === task.target_id && p.version === v),
        'CONFLICT',
      );
    } else {
      requireAcademic(
        activities.includes(task.target_id) &&
          (
            await c.query(
              "SELECT 1 FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND published_version=$4 AND status='PUBLISHED' FOR SHARE",
              [t, o, task.target_id, v],
            )
          ).rowCount,
        'CONFLICT',
      );
      await requireProgress(c, actor, o, task.target_id);
      if (
        (await c.query("SELECT to_regclass('zhiban_classroom.joint_tasks') AS rel")).rows[0].rel
      ) {
        const [pair] = (
          await c.query(
            'SELECT resource_id,publication_id FROM zhiban_classroom.joint_tasks WHERE tenant_id=$1 AND dispatch_id=$2',
            [t, id],
          )
        ).rows;
        requireAcademic(
          !pair ||
            pins.some(
              (p) =>
                p.id === pair.resource_id &&
                p.publication === pair.publication_id &&
                p.source === 'INTERACTIVE',
            ),
          'CONFLICT',
        );
      }
    }
    entered = !!(
      await c.query(
        'SELECT 1 FROM zhiban_classroom.entries WHERE tenant_id=$1 AND dispatch_id=$2 AND membership_id=$3 AND entered_at>=$4',
        [t, id, m, enrolledAt],
      )
    ).rowCount;
  } else
    requireAcademic(
      pins.some((p) => p.id === id && p.source === source && p.version === v),
      'CONFLICT',
    );
  const unit = units.find((u) => u.target === target);
  return { entered, unit, session };
}
