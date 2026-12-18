import { causes } from '../../../domain/tutor/practice';
import type { PoolClient } from 'pg';
import { v7 } from 'uuid';
import {
  academicAdmin,
  academicId,
  requireAcademic as check,
  type AcademicActor,
} from '../../../domain/academic/model';
import { digest } from '../../../domain/tutor/model';
import type { KnowledgePg } from '../../tutor/postgres/knowledge';
import { discussionText } from '../../../domain/discussion/model';
import { exact } from '../../../domain/quiz/model';

type Input = Record<string, unknown>;
type Item = {
  id: string;
  revision: number;
  owner_id: string;
  kind: string;
  state: string;
  anchor: string;
  data: Record<string, string>;
  changed_at: string;
};
const editorial = ['UNIT', 'ENGLISH', 'MAP', 'MICRO'];
const shared = ['SUBMITTED', 'REVIEWED'];
const active = `EXISTS(SELECT 1 FROM zhiban_academic.enrollments e WHERE e.tenant_id=c.tenant_id AND e.offering_id=c.offering_id AND e.id=c.enrollment_id AND e.membership_id=c.owner_id AND e.valid_from=c.enrolled_at AND e.status='ACTIVE' AND e.valid_until IS NULL AND e.valid_from<=$3)`;
function fields(x: unknown) {
  const keys = ['title', 'text', 'tag', 'place', 'task', 'proof', 'rank', 'page'];
  const offline = typeof x === 'object' && x !== null && Object.hasOwn(x, 'offline');
  const clip = typeof x === 'object' && x !== null && Object.hasOwn(x, 'clip');
  if (clip) keys.push('clip');
  if (offline) keys.push('offline');
  const binds = typeof x === 'object' && x !== null && Object.hasOwn(x, 'criterion');
  exact(x, binds ? [...keys, 'criterion'] : keys);
  check(Number.isSafeInteger(x.page) && Number(x.page) > 0 && Number(x.page) <= 100000);
  check(Number.isSafeInteger(x.rank) && Number(x.rank) >= 0 && Number(x.rank) <= 9999);
  return {
    ...(clip ? { clip: discussionText(x.clip, 30) } : {}),
    ...(offline ? { offline: discussionText(x.offline, 30) } : {}),
    ...(binds ? { criterion: discussionText(x.criterion, 64) } : {}),
    title: discussionText(x.title, 120),
    text: discussionText(x.text, 3000),
    tag: x.tag === '' ? '' : discussionText(x.tag, 100),
    place: x.place === '' ? '' : discussionText(x.place, 300),
    task: x.task === '' ? '' : discussionText(x.task, 100),
    proof: x.proof === '' ? '' : academicId(x.proof),
    rank: Number(x.rank),
    page: Number(x.page),
  };
}
async function receipt(c: PoolClient, a: AcademicActor, o: string, x: Input, key: string) {
  const intent = digest([o, x]);
  const old = (
    await c.query(
      'SELECT intent,id,revision FROM zhiban_learner.collection_events WHERE tenant_id=$1 AND actor_id=$2 AND command_key=$3',
      [a.tenantId, a.membershipId, key],
    )
  ).rows[0];
  if (old) check(old.intent === intent, 'CONFLICT');
  return { intent, old };
}
async function record(
  c: PoolClient,
  a: AcademicActor,
  o: string,
  id: string,
  revision: number,
  key: string,
  intent: string,
  action: string,
) {
  await c.query(
    'INSERT INTO zhiban_learner.collection_events VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [a.tenantId, o, id, revision, a.membershipId, key, intent, action, a.now],
  );
  return { id, revision };
}
export async function collection(
  c: PoolClient,
  a: AcademicActor,
  o: string,
  v: Awaited<ReturnType<KnowledgePg['catalog']>>,
  x: Input,
  key: string,
  origin?: { from: string; id: string; revision: number },
) {
  const teacher = x.mode === 'TEACHER';
  check(
    (teacher || (x.mode === 'STUDENT' && v.enrollmentId)) &&
      (v.open || (!teacher && ['INDEX', 'EXPORT', 'TRIAL'].includes(String(x.action)))),
    'FORBIDDEN',
  );
  const args = [a.tenantId, o, a.now];
  const since = teacher
    ? null
    : (
        await c.query(
          "SELECT valid_from FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND membership_id=$4 AND status='ACTIVE' AND valid_until IS NULL FOR SHARE",
          [a.tenantId, o, v.enrollmentId, a.membershipId],
        )
      ).rows[0]?.valid_from;
  check(teacher || since != null, 'FORBIDDEN');
  const anchors = v.refs.filter(
    (r) => !v.chapters.some((ch) => ch.units.some((u) => u.target === r.id && u.progress)),
  );
  const units = v.chapters.flatMap((ch) =>
    ch.units.filter((u) => u.kind === 'ACTIVITY' && !u.progress).map((u) => ({ id: u.target, ch })),
  );
  const tasks = (
    await c.query(
      `SELECT a.id,a.published_version AS version,av.title FROM zhiban_learning.activities a JOIN zhiban_learning.activity_versions av ON av.tenant_id=a.tenant_id AND av.activity_id=a.id AND av.version=a.published_version WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.id=ANY($3::uuid[]) AND a.status='PUBLISHED' FOR SHARE OF a`,
      [a.tenantId, o, units.map((u) => u.id)],
    )
  ).rows.map((r) => ({
    ...r,
    key: r.id + '@' + r.version,
    chapter: units.find((u) => u.id === r.id)!.ch.id,
  }));
  // A cursor narrows the same authorized submission set, never a source of authority.
  const page = x.action === 'LIST' && Object.hasOwn(x, 'before');
  const lookup = x.action === 'LIST' && Object.hasOwn(x, 'proofId');
  if (page || lookup) check(!teacher && !(page && lookup), 'FORBIDDEN');
  const before = page ? academicId(x.before) : null;
  const proofId = lookup
    ? academicId(x.proofId)
    : x.action === 'SAVE' && x.kind === 'WORK'
      ? academicId((x.data as Input | null)?.proof)
      : null;
  const proofs =
    teacher || (x.action !== 'LIST' && !proofId)
      ? []
      : (
          await c.query(
            `SELECT s.id,s.version,s.submitted_at,t.activity_id,t.activity_version, s.answer, f.feedback FROM zhiban_learning.attempts t JOIN zhiban_learning.submissions s ON s.tenant_id=t.tenant_id AND s.attempt_id=t.id JOIN zhiban_learning.activities act ON act.tenant_id=t.tenant_id AND act.id=t.activity_id AND act.activity_type='TEXT_RESPONSE' AND act.published_version=t.activity_version
 LEFT JOIN LATERAL(SELECT feedback FROM zhiban_assessment.publications WHERE tenant_id=t.tenant_id AND submission_id=s.id ORDER BY version DESC LIMIT 1) f ON true
 WHERE t.tenant_id=$1 AND t.offering_id=$2 AND t.membership_id=$3 AND t.enrollment_id=$4 AND t.started_at>=$5 AND t.activity_id=ANY($6::uuid[]) AND ($7::uuid IS NULL OR s.id=$7)
 AND ($8::uuid IS NULL OR (s.submitted_at,s.id)<(
 SELECT prev.submitted_at,prev.id FROM zhiban_learning.submissions prev
 JOIN zhiban_learning.attempts own ON own.tenant_id=prev.tenant_id AND own.id=prev.attempt_id
 WHERE prev.tenant_id=$1 AND prev.id=$8 AND own.offering_id=$2 AND own.membership_id=$3 AND own.enrollment_id=$4 AND own.started_at>=$5 AND own.activity_id=ANY($6::uuid[])))
 ORDER BY s.submitted_at DESC,s.id DESC LIMIT 101`,
            [
              a.tenantId,
              o,
              a.membershipId,
              v.enrollmentId,
              since,
              tasks.map((t) => t.id),
              proofId,
              before,
            ],
          )
        ).rows;
  const visibility = teacher
    ? `((c.enrollment_id IS NULL AND ($4 OR c.state='LIVE')) OR (c.kind IN ('WORK','PRIOR','CORRECTION') AND c.state IN ('SUBMITTED','REVIEWED') AND ${active}))`
    : `((c.enrollment_id IS NULL AND c.state='LIVE') OR (c.owner_id=$4 AND c.enrollment_id=$5 AND c.enrolled_at=$6 AND ${active}))`;
  const records = (
    await c.query<Item>(
      `SELECT c.* FROM zhiban_learner.collection c WHERE c.tenant_id=$1 AND c.offering_id=$2 AND c.state<>'REMOVED' AND ${visibility} ORDER BY c.changed_at DESC`,
      teacher ? [...args, v.manage] : [...args, a.membershipId, v.enrollmentId, since],
    )
  ).rows;
  const criterion = (key: string, task: string, anchor: string) =>
    records.find(
      (t) =>
        ['MAP', 'MICRO'].includes(t.kind) &&
        t.state === 'LIVE' &&
        t.id + '@' + t.revision === key &&
        t.data.task === task &&
        t.anchor === anchor,
    );
  const activeLinks = new Set<string>();
  if (records.some((r) => r.kind === 'CORRECTION')) {
    const links = (
      await c.query(
        `SELECT DISTINCT ON (activity_id) activity_id,revision,pin,enabled FROM zhiban_learner.goal_links WHERE tenant_id=$1 AND offering_id=$2 ORDER BY activity_id,revision DESC`,
        [a.tenantId, o],
      )
    ).rows;
    for (const link of links)
      if (link.enabled) activeLinks.add(link.activity_id + '/' + link.revision + '/' + link.pin);
  }
  function valid(r: Item) {
    if (
      r.kind === 'CORRECTION' &&
      !activeLinks.has(r.data.attemptKey.split('/').slice(0, 2).join('/') + '/' + r.anchor)
    )
      return false;
    const ref = anchors.find((u) => u.pin === r.anchor);
    return (
      !!ref &&
      (!r.data.criterion || criterion(r.data.criterion, r.data.task, r.anchor) !== undefined) &&
      (!r.data.task || tasks.some((t) => t.key === r.data.task && t.chapter === ref.chapterId))
    );
  }
  if (x.action === 'TRIAL') {
    exact(x, ['type', 'mode', 'action', 'id']);
    const id = academicId(x.id);
    const r = records.find(
      (t) => t.id === id && t.kind === 'WORK' && t.state === 'REVIEWED' && t.data.endorsement,
    );
    check(r, 'FORBIDDEN');
    const history = (
      await c.query(
        `SELECT revision,action,created_at FROM zhiban_learner.collection_events WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND action IN ('ENDORSE','RETRACT') ORDER BY revision DESC LIMIT 20`,
        [a.tenantId, o, id],
      )
    ).rows;
    const standard = criterion(r.data.criterion, r.data.task, r.anchor);
    const state =
      r.data.endorsement === 'REVOKED'
        ? 'REVOKED'
        : valid(r) && standard?.kind === 'MICRO'
          ? 'TRIAL'
          : 'STALE';
    return {
      trial: {
        id,
        revision: r.revision,
        state,
        history,
        version: r.data.criterion,
        task: r.data.task,
        submission: r.data.proof,
        ...(state === 'TRIAL' && standard
          ? {
              issuer: standard.data.tag,
              title: standard.data.title,
              requirements: standard.data.place,
              objective: anchors.find((ref) => ref.pin === r.anchor)?.objective,
              criteria: standard.data.text,
            }
          : {}),
        scope: '技术演练，非校内证书或正式学分',
      },
    };
  }
  if (x.action === 'EXPORT_NOTE') {
    exact(x, ['type', 'mode', 'action', 'id', 'revision']);
    check(!teacher, 'FORBIDDEN');
    const id = academicId(x.id);
    const item = records.find(
      (r) =>
        r.id === id && r.kind === 'NOTE' && r.owner_id === a.membershipId && r.state === 'PRIVATE',
    );
    check(item, 'FORBIDDEN');
    check(item.revision === x.revision && valid(item), 'CONFLICT');
    const ref = anchors.find((r) => r.pin === item.anchor)!;
    const { title, text, tag, page, place } = item.data;
    return {
      note: {
        title,
        text,
        tag,
        page,
        place,
        chapter: ref.chapter,
        publication: ref.publication,
        pin: ref.pin,
        revision: item.revision,
        updatedAt: item.changed_at,
      },
    };
  }
  if (x.action === 'EXPORT') {
    exact(x, ['type', 'mode', 'action', 'items']);
    check(!teacher, 'FORBIDDEN');
    check(Array.isArray(x.items) && x.items.length > 0 && x.items.length <= 50);
    const ids = new Set<string>();
    const works = x.items.map((e: unknown) => {
      exact(e, ['id', 'revision']);
      const id = academicId(e.id);
      check(!ids.has(id));
      ids.add(id);
      const r = records.find(
        (w) =>
          w.id === id &&
          w.revision === e.revision &&
          w.kind === 'WORK' &&
          w.owner_id === a.membershipId &&
          valid(w),
      );
      check(r, 'CONFLICT');
      const ref = anchors.find((t) => t.pin === r.anchor)!;
      const task = tasks.find((t) => t.key === r.data.task)!;
      return {
        id,
        revision: r.revision,
        chapter: ref.chapter,
        objective: ref.objective,
        publication: ref.publication,
        task: task.title,
        version: task.version,
        submission: r.data.proof,
        offeringId: o,
        template: r.data.criterion ?? null,
        review: r.data.endorsement ?? null,
        title: r.data.title,
        category: r.data.tag,
        description: r.data.text,
        contribution: r.data.place,
        updatedAt: r.changed_at,
      };
    });
    return { works, checkedAt: a.now };
  }
  if (x.action === 'INDEX') {
    exact(x, ['type', 'mode', 'action']);
    check(!teacher, 'FORBIDDEN');
    return {
      closed: !v.open,
      chapters: v.chapters.map((ch) => ({ title: ch.title, objective: ch.studyPlan?.objective })),
      activities: (
        await c.query(
          `SELECT av.title,t.activity_version AS version, count(DISTINCT s.id)::int AS submitted,
       min(s.submitted_at) AS earliest, max(s.submitted_at) AS latest,
       (array_agg(f.feedback ORDER BY s.submitted_at DESC,s.id DESC))[1] AS feedback,
       jsonb_agg(jsonb_build_object('at',s.submitted_at::text,'version',s.version,'feedback',f.feedback)
          ORDER BY s.submitted_at,s.id) AS revisions
       FROM zhiban_learning.attempts t JOIN zhiban_learning.activity_versions av ON (av.tenant_id,av.offering_id,av.activity_id,av.version)=(t.tenant_id,t.offering_id,t.activity_id,t.activity_version)
       JOIN zhiban_learning.submissions s ON s.tenant_id=t.tenant_id AND s.attempt_id=t.id
       LEFT JOIN LATERAL(SELECT feedback FROM zhiban_assessment.publications WHERE tenant_id=t.tenant_id AND submission_id=s.id ORDER BY version DESC LIMIT 1) f ON true
       WHERE t.tenant_id=$1 AND t.offering_id=$2 AND t.membership_id=$3 AND t.enrollment_id=$4 AND t.started_at>=$5
       GROUP BY t.activity_id,av.title,t.activity_version ORDER BY latest DESC,t.activity_id,t.activity_version`,
          [a.tenantId, o, a.membershipId, v.enrollmentId, since],
        )
      ).rows,
      // Project only released task labels and the learner's outcomes. Never return answer keys,
      // private reflection, question text or other members' evidence through this index.
      practiceHistory: (
        await c.query(
          `SELECT av.title,l.activity_version AS version,l.revision AS link,
          jsonb_agg(jsonb_build_object('at',e.created_at::text,'stage',jsonb_array_length(e.snapshot->'steps'),
             'round',coalesce((e.snapshot->>'rounds')::int,1),'correct',e.snapshot->'steps'->-1->'correct')
             ORDER BY e.revision) AS events
         FROM zhiban_learner.goal_evidence e
         JOIN zhiban_learner.goal_links l ON (l.tenant_id,l.offering_id,l.activity_id,l.revision)=(e.tenant_id,e.offering_id,e.activity_id,e.link_revision)
         JOIN zhiban_learning.activity_versions av ON (av.tenant_id,av.offering_id,av.activity_id,av.version)=(l.tenant_id,l.offering_id,l.activity_id,l.activity_version)
         WHERE e.tenant_id=$1 AND e.offering_id=$2 AND e.membership_id=$3 AND e.enrollment_id=$4 AND e.enrolled_at=$5 AND e.action='ANSWER'
         GROUP BY l.activity_id,l.revision,l.activity_version,av.title ORDER BY max(e.created_at) DESC,l.activity_id,l.revision DESC`,
          [a.tenantId, o, a.membershipId, v.enrollmentId, since],
        )
      ).rows,
      practice: (
        await c.query(
          `SELECT count(*)::int AS attempts, count(*) FILTER(WHERE snapshot->'steps'->-1->>'correct'='true')::int AS correct FROM zhiban_learner.goal_evidence WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3 AND enrollment_id=$4 AND enrolled_at=$5 AND action='ANSWER'`,
          [a.tenantId, o, a.membershipId, v.enrollmentId, since],
        )
      ).rows[0],
      entries: records
        .filter(
          (r) =>
            r.owner_id === a.membershipId &&
            (r.kind === 'WORK' || (v.open && r.kind === 'NOTE')) &&
            (valid(r) || !!r.data.endorsement),
        )
        .map((r) => ({
          ...(r.kind === 'WORK'
            ? {
                id: r.id,
                category: r.data.tag,
                rank: r.data.rank,
                trial: r.data.endorsement,
                stale: !valid(r),
              }
            : { noteId: r.id, category: r.data.tag }),
          title: r.data.title,
          label: r.kind === 'WORK' ? '我的作品' : '私人笔记',
          revision: r.revision,
        })),
    };
  }
  if (x.action === 'LIST') {
    exact(x, ['type', 'action', 'mode', ...(page ? ['before'] : lookup ? ['proofId'] : [])]);
    if (lookup) check(proofs.length === 1, 'FORBIDDEN');
    return {
      manage: v.manage,
      tasks,
      proofs: proofs.slice(0, 100),
      nextProof: proofs.length > 100 ? proofs[99].id : null,
      records: records
        .filter(
          (r) =>
            valid(r) ||
            (teacher ? v.manage && editorial.includes(r.kind) : r.owner_id === a.membershipId),
        )
        .map(({ id, revision, kind, state, anchor, data, changed_at, owner_id }) => ({
          id,
          revision,
          kind,
          state,
          anchor,
          data: teacher
            ? data
            : Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'origin')),
          changed_at,
          mine: owner_id === a.membershipId,
          stale: !valid({ id, revision, kind, state, anchor, data, changed_at, owner_id }),
        })),
    };
  }
  const cmd = String(x.action);
  if (['PUBLISH', 'UNPUBLISH'].includes(cmd)) check(teacher && v.manage, 'FORBIDDEN');
  const save = cmd === 'SAVE',
    annotate = cmd === 'ANNOTATE';
  exact(x, [
    'type',
    'mode',
    'action',
    'id',
    'revision',
    ...(annotate
      ? ['activity', 'seq', 'link', 'anchor', 'cause']
      : save
        ? ['kind', 'anchor', 'data']
        : ['REVIEW', 'ENDORSE', 'RETRACT'].includes(cmd)
          ? ['comment']
          : []),
  ]);
  const id = x.id === null ? v7() : academicId(x.id);
  const { intent, old } = await receipt(c, a, o, origin ? { ...x, origin } : x, key);
  if (old) return { id: old.id, revision: old.revision };
  const r = records.find((t) => t.id === id);
  check(
    r ? x.revision === r.revision : x.id === null && (save || annotate) && x.revision === 0,
    'CONFLICT',
  );
  const revision = Number(x.revision) + 1;
  const kind = annotate ? 'CORRECTION' : (r?.kind ?? String(x.kind));
  const author = editorial.includes(kind)
    ? teacher && v.manage
    : !teacher && (!r || r.owner_id === a.membershipId);
  const anchor = save || annotate ? String(x.anchor) : r!.anchor;
  let data: object = r?.data ?? {},
    state = r?.state ?? (teacher ? 'DRAFT' : 'PRIVATE');
  if (cmd === 'ANNOTATE') {
    check(!teacher && (!r || (r.kind === 'CORRECTION' && r.state === 'PRIVATE')), 'FORBIDDEN');
    const activity = academicId(x.activity);
    check(
      Number.isSafeInteger(x.seq) &&
        Number(x.seq) > 0 &&
        Number.isSafeInteger(x.link) &&
        Number(x.link) > 0,
    );
    const task = tasks.find((t) => t.id === activity);
    const ref = anchors.find((t) => t.pin === anchor);
    check(task && ref && task.chapter === ref.chapterId, 'CONFLICT');
    const hit = (
      await c.query(
        `SELECT e.snapshot->'steps'->-1 AS step, q.content FROM zhiban_learner.goal_evidence e
       JOIN zhiban_learner.goal_links l USING(tenant_id,offering_id,activity_id)
       JOIN zhiban_learning.quiz_definitions d ON d.tenant_id=l.tenant_id AND d.activity_id=l.activity_id AND d.mode='PRACTICE'
       JOIN zhiban_learning.quiz_versions q ON q.tenant_id=l.tenant_id AND q.activity_id=l.activity_id AND q.version=l.activity_version
       WHERE e.tenant_id=$1 AND e.offering_id=$2 AND e.membership_id=$3 AND e.enrollment_id=$4 AND e.enrolled_at=$5
       AND e.activity_id=$6 AND e.link_revision=$7 AND e.revision=$8 AND e.action='ANSWER'
       AND l.revision=e.link_revision AND l.enabled AND l.pin=$9 AND l.activity_version=$10
       AND NOT EXISTS(SELECT FROM zhiban_learner.goal_links newer WHERE newer.tenant_id=l.tenant_id AND newer.offering_id=l.offering_id AND newer.activity_id=l.activity_id AND newer.revision>l.revision)`,
        [
          a.tenantId,
          o,
          a.membershipId,
          v.enrollmentId,
          since,
          activity,
          x.link,
          x.seq,
          anchor,
          task.version,
        ],
      )
    ).rows[0];
    check(hit && hit.step?.correct === false, 'CONFLICT');
    const question = hit.content.questions.find((q: { id: string }) => q.id === hit.step.question);
    check(question && typeof x.cause === 'string' && causes.includes(x.cause));
    const attemptKey = [activity, x.link, x.seq].join('/');
    check(
      !records.some(
        (t) => t.kind === 'CORRECTION' && t.data.attemptKey === attemptKey && t.id !== id,
      ) &&
        (!r || r.data.attemptKey === attemptKey),
      'CONFLICT',
    );
    data = {
      attemptKey,
      task: task.key,
      title: task.title,
      text: question.question,
      tag: x.cause,
      place: '当时选择 · ' + question.options[hit.step.choice].label,
      page: 1,
      at: hit.step.at,
    };
    state = 'PRIVATE';
  } else if (save) {
    check(
      author && kind === x.kind && [...editorial, 'NOTE', 'WORK', 'PRIOR'].includes(kind),
      'FORBIDDEN',
    );
    check(
      state === 'DRAFT' || state === 'PRIVATE' || (kind === 'PRIOR' && state === 'RETURNED'),
      'CONFLICT',
    );
    if (state === 'RETURNED') state = 'PRIVATE';
    const f = fields(x.data);
    if (f.clip) {
      check(teacher && v.manage && kind === 'UNIT', 'FORBIDDEN');
      const lines = f.text.split(/\r?\n/);
      check(
        f.clip === 'CAPTION_V1' &&
          lines.length <= 16 &&
          lines.every((line) => line.trim() && Array.from(line).length <= 42),
      );
    }
    if (f.offline)
      check(
        ['UNIT', 'ENGLISH'].includes(kind) && f.offline === 'ALLOW_TEXT' && teacher && v.manage,
        'FORBIDDEN',
      );
    const ref = anchors.find((u) => u.pin === anchor);
    check(
      ref && (!f.task || tasks.some((t) => t.key === f.task && t.chapter === ref.chapterId)),
      'CONFLICT',
    );
    check(!['UNIT', 'ENGLISH', 'MAP', 'MICRO', 'WORK'].includes(kind) || f.task);
    check(
      kind === 'WORK'
        ? proofs.some(
            (p) => p.id === f.proof && p.activity_id + '@' + p.activity_version === f.task,
          )
        : !f.proof,
      'FORBIDDEN',
    );
    if (f.criterion) check(kind === 'WORK' && criterion(f.criterion, f.task, anchor), 'CONFLICT');
    if (kind === 'ENGLISH')
      check(
        ['基础诊断', '词汇', '语法', '阅读理解', '长难句', '写作修订', '翻译', '综合模拟'].includes(
          f.tag,
        ),
      );
    check(!['PRIOR', 'MICRO', 'MAP'].includes(kind) || !!(f.tag && f.place));
    data = origin ? { ...f, origin } : r?.data.origin ? { ...f, origin: r.data.origin } : f;
  } else if (cmd === 'REMOVE') {
    check(author && ['DRAFT', 'PRIVATE'].includes(state), 'FORBIDDEN');
    state = 'REMOVED';
    data = {};
  } else if (cmd === 'PUBLISH' || cmd === 'UNPUBLISH') {
    check(teacher && author, 'FORBIDDEN');
    check(cmd === 'PUBLISH' ? state === 'DRAFT' && valid(r!) : state === 'LIVE', 'CONFLICT');
    state = cmd === 'PUBLISH' ? 'LIVE' : 'DRAFT';
  } else if (cmd === 'SHARE' || cmd === 'WITHDRAW') {
    check(!teacher && author && ['WORK', 'PRIOR', 'CORRECTION'].includes(kind), 'FORBIDDEN');
    check(cmd === 'SHARE' ? state === 'PRIVATE' && valid(r!) : shared.includes(state), 'CONFLICT');
    state = cmd === 'SHARE' ? 'SUBMITTED' : 'PRIVATE';
    if (cmd === 'WITHDRAW') data = { ...r!.data, endorsement: '', comment: '' };
  } else if (cmd === 'RETRACT') {
    check(
      teacher &&
        v.manage &&
        kind === 'WORK' &&
        r &&
        r.owner_id !== a.membershipId &&
        r.data.endorsement === 'TRIAL' &&
        state === 'REVIEWED',
      'FORBIDDEN',
    );
    data = { ...r.data, endorsement: 'REVOKED', comment: discussionText(x.comment, 600) };
  } else {
    check(
      (cmd === 'REVIEW' || cmd === 'ENDORSE') &&
        teacher &&
        r &&
        r.owner_id !== a.membershipId &&
        state === 'SUBMITTED' &&
        valid(r),
      'FORBIDDEN',
    );
    if (cmd === 'ENDORSE')
      check(
        v.manage &&
          kind === 'WORK' &&
          criterion(r.data.criterion, r.data.task, r.anchor)?.kind === 'MICRO',
        'FORBIDDEN',
      );
    data = {
      ...r.data,
      comment: discussionText(x.comment, 600),
      ...(cmd === 'ENDORSE' ? { endorsement: 'TRIAL' } : {}),
    };
    state = 'REVIEWED';
  }
  if (r) {
    const updated = await c.query(
      'UPDATE zhiban_learner.collection SET state=$4,revision=$5,anchor=$6,data=$7,changed_at=$8 WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND revision=$9',
      [a.tenantId, o, id, state, revision, anchor, JSON.stringify(data), a.now, r.revision],
    );
    check(updated.rowCount === 1, 'CONFLICT');
  } else
    await c.query(
      'INSERT INTO zhiban_learner.collection VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [
        a.tenantId,
        o,
        id,
        a.membershipId,
        teacher ? null : v.enrollmentId,
        since,
        kind,
        state,
        revision,
        anchor,
        JSON.stringify(data),
        a.now,
      ],
    );
  return record(c, a, o, id, revision, key, intent, cmd);
}
// Separate technical rehearsal, no access to certificate or credit writes.
export async function priorDecision(c: PoolClient, a: AcademicActor, x: Input, key: string) {
  check(academicAdmin(a), 'FORBIDDEN');
  const queue = `SELECT c.offering_id,c.id,c.revision,c.data,o.name FROM zhiban_learner.collection c JOIN zhiban_academic.offerings o ON o.tenant_id=c.tenant_id AND o.id=c.offering_id AND o.status='OPEN' WHERE c.tenant_id=$1 AND c.kind='PRIOR' AND c.state='REVIEWED' AND c.owner_id<>$2 AND ${active} AND NOT EXISTS(SELECT 1 FROM zhiban_learner.collection_events ev WHERE ev.tenant_id=c.tenant_id AND ev.offering_id=c.offering_id AND ev.id=c.id AND ev.revision=c.revision AND ev.actor_id=$2)`;
  const params = [a.tenantId, a.membershipId, a.now];
  if (x.action === 'LIST') {
    exact(x, ['type', 'action']);
    return { rows: (await c.query(queue + ' ORDER BY c.changed_at LIMIT 50', params)).rows };
  }
  exact(x, ['type', 'action', 'id', 'offering', 'revision', 'reason']);
  check(x.action === 'ACCEPTED' || x.action === 'RETURNED');
  const o = academicId(x.offering),
    id = academicId(x.id);
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'course-knowledge:' + a.tenantId + '/' + o,
  ]);
  const { intent, old } = await receipt(c, a, o, x, key);
  if (old) return { id: old.id, revision: old.revision };
  const r = (
    await c.query(queue + ' AND c.offering_id=$4 AND c.id=$5 FOR UPDATE OF c', [...params, o, id])
  ).rows[0];
  check(r && r.revision === x.revision, 'CONFLICT');
  const data = { ...r.data, decision: discussionText(x.reason, 500) };
  await c.query(
    'UPDATE zhiban_learner.collection SET state=$4,revision=revision+1,data=$5,changed_at=$6 WHERE tenant_id=$1 AND offering_id=$2 AND id=$3',
    [a.tenantId, o, id, x.action, JSON.stringify(data), a.now],
  );
  return record(c, a, o, id, r.revision + 1, key, intent, x.action);
}
