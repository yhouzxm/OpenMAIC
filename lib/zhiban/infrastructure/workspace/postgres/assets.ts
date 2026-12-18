import { remainingContentSlots } from '../../content/visibility';
import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { v7 } from 'uuid';
import { type AcademicActor, requireAcademic, AcademicError } from '../../../domain/academic/model';
import type { AcademicContext } from '../../../application/academic/service';
import {
  type AssetCommand,
  type TemplateContent,
  type NativePin,
  type TemplateScope,
  selectedDesign,
} from '../../../application/workspace/assets';
import {
  type CurriculumChapter,
  type CurriculumUnit,
  curriculumCommand,
} from '../../../domain/curriculum/model';
import { canonical, content as quizContent, quizCommand } from '../../../domain/quiz/model';
import { LearningPgTransaction } from '../../learning/postgres/transaction';
import { CurriculumPgTransaction } from '../../curriculum/postgres/transaction';
import { progressBarrier } from '../../curriculum/postgres/progress';
import { QuizPgTransaction } from '../../quiz/postgres/transaction';

const digest = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
type Pin = {
  source: string;
  type: string;
  version: number;
  title: string;
  detail: string;
  digest: string;
};
type Source = { source: string; publication: number; scope: TemplateScope; selection: string };
type Copy = () => Promise<string>;
const keyFor = (u: CurriculumUnit) => u.kind + '/' + u.target;

async function library(
  c: PoolClient,
  a: AcademicActor,
  x: Extract<AssetCommand, { action: 'LIBRARY' }>,
) {
  const scopes = a.grants
    .filter(
      (g) =>
        g.roleCode === 'TEACHER' &&
        g.validFrom <= a.now &&
        (g.validUntil === null || g.validUntil > a.now),
    )
    .map((g) => ({ kind: g.scopeKind, id: g.scopeId }));
  const { rows } = await c.query(
    `
 SELECT m.id,m.scope,m.title,m.publication_no AS version,m.created_at AS saved,
 jsonb_array_length(m.manifest) AS items,o.name AS source,t.name AS term,o.id AS offering,
 coalesce(p.publication_no=m.publication_no,false) AS current
 FROM zhiban_curriculum.teaching_templates m
 JOIN zhiban_academic.offerings o ON (o.tenant_id,o.id)=(m.tenant_id,m.source_id)
 JOIN zhiban_academic.courses c ON (c.tenant_id,c.id)=(o.tenant_id,o.course_id)
 JOIN zhiban_academic.terms t ON (t.tenant_id,t.id)=(o.tenant_id,o.term_id)
 LEFT JOIN zhiban_curriculum.outlines p ON (p.tenant_id,p.offering_id)=(o.tenant_id,o.id)
 WHERE m.tenant_id=$1 AND m.author_id=$2 AND c.owner_membership_id=$2 AND c.status<>'ARCHIVED' AND o.status='OPEN'
 AND EXISTS(SELECT 1 FROM jsonb_to_recordset($3::jsonb) AS g(kind text,id uuid)
 WHERE (g.kind='TENANT' AND g.id IS NULL) OR (g.kind='COURSE' AND g.id=o.course_id) OR (g.kind='CLASS' AND g.id=o.id))
 AND ($4='' OR strpos(lower(concat_ws(' ',m.title,o.name,t.name,o.code)),lower($4))>0)
 AND ($5::uuid IS NULL OR m.id<$5)
 ORDER BY m.id DESC LIMIT 21`,
    [a.tenantId, a.membershipId, JSON.stringify(scopes), x.q, x.after],
  );
  return { rows: rows.slice(0, 20), next: rows.length > 20 ? rows[19].id : null };
}

async function quota(c: PoolClient, tenant: string, target: string) {
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'material-quota:' + tenant + ':' + target,
  ]);
  return (
    await c.query(
      `SELECT count(DISTINCT r.id)::int AS count,coalesce(sum(octet_length(v.bytes)),0)::int AS size
 FROM zhiban_material.resources r JOIN zhiban_material.resolved_versions v ON v.tenant_id=r.tenant_id AND v.resource_id=r.id
 WHERE r.tenant_id=$1 AND r.offering_id=$2`,
      [tenant, target],
    )
  ).rows[0];
}

async function dependencies(
  c: PoolClient,
  guard: PoolClient,
  a: AcademicActor,
  ctx: AcademicContext,
  port: TemplateContent | undefined,
  source: string,
  target: string,
  chapters: CurriculumChapter[],
  intent?: string,
) {
  const tenant = a.tenantId;
  const pins = new Map<string, Pin>(),
    copy = new Map<string, Copy>(),
    native: (NativePin & { id: string; prepared: boolean })[] = [];
  const learning = new LearningPgTransaction(c),
    quiz = new QuizPgTransaction(c);
  let files = 0,
    bytes = 0,
    activities = 0;
  const blocked: string[] = [];
  for (const u of chapters.flatMap((ch) => ch.units)) {
    const k = keyFor(u);
    if (pins.has(k)) continue;
    const args = [tenant, source, u.target];
    const fail = (why: string) => blocked.push(u.title + ' · ' + why);
    if (u.kind === 'LECTURE') {
      if (!port) {
        fail('原生内容服务不可用');
        continue;
      }
      let pin: NativePin;
      try {
        pin = await port.verify(ctx, source, u.target);
      } catch (e) {
        if ((e as { status?: number }).status === 403) throw new AcademicError('FORBIDDEN');
        fail('发布版本无法读取，请检查课件、插图及原生服务');
        continue;
      }
      // The guard connection stays in its original tenant transaction through
      // Academic COMMIT. A concurrent withdrawal cannot change a verified pin.
      const {
        rows: [row],
      } = await guard.query(
        `SELECT active_publication_id FROM zhiban_content.resources
       WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND state='PUBLISHED' FOR SHARE`,
        args,
      );
      requireAcademic(row?.active_publication_id === pin.publication, 'CONFLICT');
      // A bridge commit can outlive a failed academic transaction. Retrying
      // the identical command reuses only its own still-quarantined drafts.
      const prepared =
        intent &&
        (
          await guard.query(
            `SELECT r.id FROM zhiban_curriculum.template_stages s
         JOIN zhiban_content.resources r ON (r.tenant_id,r.id)=(s.tenant_id,s.resource_id)
         JOIN zhiban_content.operations op ON (op.tenant_id,op.resource_id)=(s.tenant_id,s.resource_id)
         WHERE r.tenant_id=$1 AND r.offering_id=$2 AND op.actor_id=$3 AND op.action='CREATE_CONTENT'
         AND op.key_digest=$4 AND NOT EXISTS(SELECT 1 FROM zhiban_curriculum.template_releases v
         WHERE (v.tenant_id,v.resource_id)=(s.tenant_id,s.resource_id)) FOR SHARE OF r`,
            [
              tenant,
              target,
              a.membershipId,
              createHash('sha256')
                .update('template:' + intent + ':' + pin.publication)
                .digest('hex'),
            ],
          )
        ).rows[0]?.id;
      const id = prepared || v7();
      native.push({ ...pin, id, prepared: !!prepared });
      pins.set(k, {
        source: u.target,
        type: pin.native ? 'NATIVE' : pin.interactive ? 'INTERACTIVE' : 'LECTURE',
        title: pin.title,
        version: pin.version,
        digest: pin.publication,
        detail: pin.native
          ? '原生完整课件 · ' + pin.pages + ' 个场景'
          : pin.interactive
            ? '离线互动网页'
            : pin.pages + ' 页 · 独立课件草稿',
      });
      copy.set(k, async () => id);
    } else if (u.kind === 'MATERIAL') {
      const {
        rows: [m],
      } = await c.query(
        `SELECT r.publication_no,r.published_revision,v.title,v.name,v.mime,v.digest,octet_length(v.bytes) AS size
     FROM zhiban_material.resources r JOIN zhiban_material.resolved_versions v
     ON (v.tenant_id,v.resource_id,v.source_revision)=(r.tenant_id,r.id,r.published_revision)
     WHERE r.tenant_id=$1 AND r.offering_id=$2 AND r.id=$3 AND NOT archived FOR SHARE OF r`,
        args,
      );
      if (!m?.size) {
        fail('附件已归档、未发布或内容缺失');
        continue;
      }
      files++;
      bytes += m.size;
      pins.set(k, {
        source: u.target,
        type: 'MATERIAL',
        title: m.title,
        version: m.publication_no,
        digest: m.digest,
        detail: m.name + ' · 固定文件引用',
      });
      copy.set(k, async () => {
        const id = v7();
        await c.query(
          'INSERT INTO zhiban_material.resources(tenant_id,id,offering_id,created_by,source_revision) VALUES($1,$2,$3,$4,1)',
          [tenant, id, target, a.membershipId],
        );
        const insert = await c.query(
          `INSERT INTO zhiban_material.versions(tenant_id,resource_id,source_revision,title,name,mime,bytes,digest,extracted_text,parser,scanner_reference,created_at,payload_id,payload_revision)
       SELECT tenant_id,$4,1,title,name,mime,NULL,digest,extracted_text,parser,scanner_reference,$5,coalesce(payload_id,resource_id),coalesce(payload_revision,source_revision)
       FROM zhiban_material.versions WHERE tenant_id=$1 AND resource_id=$2 AND source_revision=$3`,
          [tenant, u.target, m.published_revision, id, a.now],
        );
        requireAcademic(insert.rowCount === 1, 'CONFLICT');
        return id;
      });
    } else {
      const {
        rows: [v],
      } = await c.query(
        `SELECT a.activity_type,v.title,v.prompt,v.version,d.mode,q.content,q.content_hash FROM zhiban_learning.activities a
       JOIN zhiban_learning.activity_versions v ON (v.tenant_id,v.activity_id,v.version)=(a.tenant_id,a.id,a.published_version)
       LEFT JOIN zhiban_learning.quiz_definitions d ON (d.tenant_id,d.activity_id)=(a.tenant_id,a.id)
       LEFT JOIN zhiban_learning.quiz_versions q ON (q.tenant_id,q.activity_id,q.version)=(a.tenant_id,a.id,v.version)
       WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.id=$3 AND a.status='PUBLISHED' FOR SHARE OF a`,
        args,
      );
      if (!v) {
        fail('活动未发布或已撤回');
        continue;
      }
      const common = { title: v.title, allowResubmit: false, deadlineAt: null, maxAttempts: null };
      let detail: string;
      if (v.activity_type === 'QUIZ') {
        if (!v.content || digest(v.content) !== v.content_hash) {
          fail('测验版本校验失败');
          continue;
        }
        const content = quizContent(v.content, true);
        detail =
          (v.mode === 'ASSESSED' ? '计分测验' : '练习测验') +
          ' · ' +
          content.questions.length +
          ' 题';
        for (const question of content.questions) question.id = randomUUID();
        const command = quizCommand({
          ...common,
          type: 'CREATE_QUIZ',
          mode: v.mode,
          content,
          maxAttempts: 1,
        });
        copy.set(k, async () => String((await quiz.execute(a, target, command, v7())).id));
      } else if (v.activity_type === 'TEXT_RESPONSE') {
        detail = '文字作业 · 仅题干';
        copy.set(k, async () =>
          String(
            (
              await learning.execute(
                a,
                target,
                {
                  ...common,
                  type: 'CREATE_ACTIVITY',
                  prompt: v.prompt,
                  template: { offering: source, activity: u.target, version: v.version },
                },
                v7(),
              )
            ).id,
          ),
        );
      } else {
        fail('此活动尚无安全复制合同');
        continue;
      }
      activities++;
      pins.set(k, {
        source: u.target,
        type: v.activity_type,
        title: v.title,
        version: v.version,
        digest: digest([v.title, v.prompt, v.mode ?? null, v.content_hash ?? null]),
        detail,
      });
    }
  }
  if (source !== target) {
    if (native.length && native.length > (await remainingContentSlots(guard, tenant, target)))
      blocked.push('目标班讲义和课件将超过 100 项，请减少复用范围。');
    if (files) {
      const used = await quota(c, tenant, target);
      if (files + used.count > 100 || bytes + used.size > 33554432)
        blocked.push('目标班附件将超过 100 项或 32 MiB 配额');
    }
    if (activities) {
      const result = await c.query(
        'SELECT count(*)::int AS count FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2',
        [tenant, target],
      );
      if (result.rows[0].count + activities > 500) blocked.push('目标班学习活动将超过 500 项');
    }
  }
  return { pins, copy, native, blocked };
}

export async function teachingAssets(
  c: PoolClient,
  guard: PoolClient,
  a: AcademicActor,
  ctx: AcademicContext,
  x: AssetCommand,
  port?: TemplateContent,
) {
  const t = a.tenantId,
    m = a.membershipId,
    o = x.target;
  const learning = new LearningPgTransaction(c);
  const goal = (await learning.authorAccess(a, o)).offering;
  if (x.action === 'LIBRARY') return library(c, a, x);
  if (x.action === 'RECEIPTS')
    return {
      rows: (
        await c.query(
          `SELECT r.created_at AS imported,r.receipt,m.title,m.publication_no AS version
 FROM zhiban_curriculum.template_imports r JOIN zhiban_curriculum.teaching_templates m ON (m.tenant_id,m.id)=(r.tenant_id,r.template_id)
 WHERE r.tenant_id=$1 AND r.author_id=$2 AND r.target_id=$3 ORDER BY r.created_at DESC LIMIT 20`,
          [t, m, o],
        )
      ).rows,
    };
  let source: Source;
  if ('template' in x) {
    const {
      rows: [saved],
    } = await c.query(
      'SELECT * FROM zhiban_curriculum.teaching_templates WHERE tenant_id=$1 AND author_id=$2 AND id=$3',
      [t, m, x.template],
    );
    requireAcademic(saved, 'NOT_FOUND');
    source = {
      source: saved.source_id,
      scope: saved.scope,
      publication: saved.publication_no,
      selection: saved.selection,
    };
  } else
    source = {
      source: x.source,
      scope: x.scope,
      publication: x.publication,
      selection: x.selection,
    };
  const origin = (await learning.authorAccess(a, source.source)).offering;
  requireAcademic(goal.status === 'OPEN' && origin.status === 'OPEN', 'INVALID_STATE');
  if (x.action === 'IMPORT') {
    requireAcademic(o !== source.source, 'INVALID_STATE');
    requireAcademic(!x.destination || source.scope === 'UNIT');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'template:' + t + ':' + x.key,
    ]);
    const {
      rows: [prior],
    } = await c.query(
      'SELECT author_id,intent,receipt FROM zhiban_curriculum.template_imports WHERE tenant_id=$1 AND command_id=$2',
      [t, x.key],
    );
    if (prior) {
      requireAcademic(prior.author_id === m && prior.intent === digest(x), 'CONFLICT');
      return prior.receipt;
    }
  }
  for (const id of [...new Set([source.source, o])].sort()) await progressBarrier(c, a, id);
  const {
    rows: [base],
  } = await c.query(
    'SELECT published,publication_no FROM zhiban_curriculum.outlines WHERE tenant_id=$1 AND offering_id=$2 FOR SHARE',
    [t, source.source],
  );
  requireAcademic(base?.publication_no === source.publication, 'CONFLICT');
  const { rows, warnings } = selectedDesign(base.published, source);
  requireAcademic(
    rows.some((ch) => ch.units.length),
    'INVALID_STATE',
  );
  const title =
    source.scope === 'COURSE'
      ? String(origin.name)
      : source.scope === 'CHAPTER'
        ? rows[0].title
        : rows[0].units[0].title;
  const {
    rows: [dest],
  } = await c.query(
    'SELECT revision::text,draft,publication_no FROM zhiban_curriculum.outlines WHERE tenant_id=$1 AND offering_id=$2 FOR UPDATE',
    [t, o],
  );
  const revision: string = dest?.revision ?? '1',
    draft: CurriculumChapter[] = dest?.draft ?? [];
  if (x.action === 'IMPORT') requireAcademic(revision === x.revision, 'CONFLICT');
  const { pins, native, copy, blocked } = await dependencies(
    c,
    guard,
    a,
    ctx,
    port,
    source.source,
    o,
    rows,
    x.action === 'IMPORT' ? digest(x) : undefined,
  );
  const manifest = [...pins.values()];
  const fingerprint = digest([source, rows, manifest]);
  if ('template' in x) {
    const {
      rows: [ref],
    } = await c.query(
      'SELECT fingerprint FROM zhiban_curriculum.teaching_templates WHERE tenant_id=$1 AND id=$2 AND author_id=$3',
      [t, x.template, m],
    );
    requireAcademic(ref?.fingerprint === fingerprint, 'CONFLICT');
    if (source.source === o) blocked.push('请在另一个有权教学班打开模板库。');
    if (source.scope === 'COURSE' && (draft.length || dest?.publication_no))
      blocked.push('完整课程模板仅用于从未发布的空目录。');
    if (
      draft.length + rows.length > 50 &&
      (source.scope !== 'UNIT' || (x.action === 'IMPORT' && !x.destination))
    )
      blocked.push('目录最多 50 章。');
    if ([...draft, ...rows].flatMap((ch) => ch.units).length > 200)
      blocked.push('目录最多 200 个单元。');
  }
  if (manifest.some((p) => ['TEXT_RESPONSE', 'QUIZ'].includes(p.type)))
    warnings.push('不复制截止时间和重交安排。请复核题目、分值和作答次数。');
  const preview = {
    title,
    scope: source.scope,
    publication: source.publication,
    source: origin.name,
    target: goal.name,
    allowNewChapter: draft.length < 50,
    revision,
    fingerprint,
    blocked,
    warnings,
    chapters: rows.map((ch) => ({
      title: ch.title,
      plan: ch.studyPlan ?? null,
      items: ch.units.map((u) => {
        const p = pins.get(keyFor(u));
        return {
          title: u.title,
          version: p?.version ?? null,
          type: p?.type ?? u.kind,
          detail: p?.detail ?? '暂不可用',
        };
      }),
    })),
  };
  if (x.action === 'INSPECT' || x.action === 'PREVIEW') return preview;
  requireAcademic(x.fingerprint === fingerprint, 'CONFLICT');
  requireAcademic(!blocked.length, 'INVALID_STATE');
  if (x.action === 'SAVE') {
    await c.query(
      `INSERT INTO zhiban_curriculum.teaching_templates VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(tenant_id,author_id,source_id,fingerprint) DO NOTHING`,
      [
        t,
        v7(),
        m,
        source.source,
        source.publication,
        source.scope,
        source.selection,
        title,
        fingerprint,
        JSON.stringify(manifest),
        a.now,
      ],
    );
    const {
      rows: [result],
    } = await c.query(
      'SELECT id FROM zhiban_curriculum.teaching_templates WHERE tenant_id=$1 AND author_id=$2 AND source_id=$3 AND fingerprint=$4',
      [t, m, source.source, fingerprint],
    );
    return { id: result.id, title };
  }
  // Only minimal, reconstituted inputs go through the original domain writers.
  // No graph edges point at source activities after this transaction.
  const ids = new Map<string, string>();
  for (const [key, create] of copy) ids.set(key, await create());
  const additions = rows.map((ch) => ({
    ...ch,
    id: v7(),
    units: ch.units.map((u) => ({ ...u, id: v7(), target: ids.get(keyFor(u))! })),
  }));
  const focus = x.destination ?? additions[0].id;
  if (x.destination) {
    const destChapter = draft.find((ch) => ch.id === x.destination);
    requireAcademic(destChapter, 'CONFLICT');
    destChapter.units.push(...additions[0].units);
  } else draft.push(...additions);
  const cmd = curriculumCommand({ type: 'SAVE_OUTLINE', revision, chapters: draft });
  const lectureIds = new Set(native.map((item) => item.id));
  const existing = draft.flatMap((ch) =>
    ch.units.filter((u) => u.kind === 'LECTURE' && !lectureIds.has(u.target)).map((u) => u.target),
  );
  if (existing.length) {
    const lectures = await guard.query(
      "SELECT id FROM zhiban_content.resources WHERE tenant_id=$1 AND offering_id=$2 AND id=ANY($3::uuid[]) AND state<>'WITHDRAWN' FOR SHARE",
      [t, o, existing],
    );
    for (const row of lectures.rows) lectureIds.add(row.id);
  }
  const result = await new CurriculumPgTransaction(c).execute(a, o, cmd, v7(), lectureIds);
  const receipt = {
    revision: result.revision,
    focus,
    title,
    authority: 'BOTH_COURSE_OWNERS',
    source: source.source,
    publication: source.publication,
    template: x.template,
    items: [...pins.entries()].map(([key, p]) => ({
      title: p.title,
      source: p.source,
      version: p.version,
      type: p.type,
      id: ids.get(key),
      status: 'DRAFT',
    })),
    warnings,
  };
  await c.query('INSERT INTO zhiban_curriculum.template_imports VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [
    t,
    x.key,
    m,
    o,
    x.template,
    digest(x),
    JSON.stringify(receipt),
    a.now,
  ]);
  if (native.length) {
    requireAcademic(port, 'UNAVAILABLE');
    try {
      await port.stage(
        ctx,
        source.source,
        o,
        native.filter((item) => !item.prepared),
        digest(x),
      );
    } catch (error) {
      const status = (error as { status?: number }).status;
      throw new AcademicError(
        status === 403 ? 'FORBIDDEN' : status === 409 ? 'CONFLICT' : 'UNAVAILABLE',
      );
    }
    await c.query(
      'INSERT INTO zhiban_curriculum.template_releases SELECT $1,unnest($2::uuid[]),$3',
      [t, native.map((item) => item.id), x.key],
    );
  }
  return receipt;
}
