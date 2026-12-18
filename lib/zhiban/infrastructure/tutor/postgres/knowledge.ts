import { collection } from '../../learner/postgres/collection';
import type { PoolClient } from 'pg';
import { v7 } from 'uuid';
import { type AcademicActor, requireAcademic, academicId } from '../../../domain/academic/model';
import { type CurriculumChapter } from '../../../domain/curriculum/model';
import { type FAQ, type Editorial, risky } from '../../../domain/tutor/knowledge';
import { digest, type TutorMode } from '../../../domain/tutor/model';
import { LearningPgTransaction } from '../../learning/postgres/transaction';

import {
  advance,
  causes,
  describe,
  eligible,
  emptyEvidence,
  phases,
  practiceRequest,
  reviewIndex,
  type Evidence,
} from '../../../domain/tutor/practice';
import type { Question } from '../../../domain/quiz/model';
export class KnowledgePg {
  constructor(
    private c: PoolClient,
    private guard?: PoolClient,
  ) {}
  async catalog(a: AcademicActor, o: string, mode: TutorMode) {
    const access = await new LearningPgTransaction(this.c).access(a, o, mode);
    requireAcademic(this.guard, 'UNAVAILABLE');
    const args = [a.tenantId, o];
    const manage =
      mode === 'TEACHER' && access.canManageContent && access.offering.status === 'OPEN';
    await this.c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      'course-knowledge:' + args.join('/'),
    ]);
    const policy = (
      await this.c.query(
        "SELECT enabled,revision::text,guidance,(to_jsonb(p)->>'peer_enabled')::boolean AS peer_enabled FROM zhiban_tutor.policies p WHERE tenant_id=$1 AND offering_id=$2 FOR SHARE",
        args,
      )
    ).rows[0];
    const outline = (
      await this.c.query(
        'SELECT publication_no,published FROM zhiban_curriculum.outlines WHERE tenant_id=$1 AND offering_id=$2 FOR SHARE',
        args,
      )
    ).rows[0];
    const chapters: CurriculumChapter[] = outline?.published ?? [];
    const keys = chapters.flatMap((ch) =>
      ch.units.filter((u) => u.kind !== 'ACTIVITY').map((u) => u.target),
    );
    const docs = (
      await this.c.query(
        `SELECT r.id,r.publication_no,v.title,v.digest,v.extracted_text FROM zhiban_material.resources r
    JOIN zhiban_material.versions v ON (v.tenant_id,v.resource_id,v.source_revision)=(r.tenant_id,r.id,r.published_revision)
    WHERE r.tenant_id=$1 AND r.offering_id=$2 AND r.id=ANY($3::uuid[]) AND NOT r.archived AND r.publication_no>0 FOR SHARE OF r`,
        [...args, keys],
      )
    ).rows;
    const lectures = (
      await this.guard.query(
        `SELECT id,active_publication_id FROM zhiban_content.resources WHERE tenant_id=$1 AND offering_id=$2 AND id=ANY($3::uuid[]) AND state='PUBLISHED' FOR SHARE`,
        [...args, keys],
      )
    ).rows;
    const refs = [];
    const used = new Set<string>();
    for (const ch of chapters)
      for (const u of ch.units) {
        if (u.kind === 'ACTIVITY' || used.has(u.target)) continue;
        used.add(u.target);
        const m = u.kind === 'MATERIAL' ? docs.find((v) => v.id === u.target) : undefined;
        const publication: string | undefined =
          u.kind === 'MATERIAL'
            ? m && String(m.publication_no)
            : lectures.find((l) => l.id === u.target)?.active_publication_id;
        if (!publication) continue;
        const objective = ch.studyPlan?.objective ?? '';
        const pin = digest([
          a.tenantId,
          o,
          ch.id,
          ch.title,
          objective,
          u.kind,
          u.target,
          publication,
          m?.digest ?? null,
        ]);
        refs.push({
          id: u.target,
          kind: u.kind,
          chapterId: ch.id,
          chapter: ch.title,
          objective,
          publication,
          pin,
          material: m
            ? {
                title: String(m.title),
                text: String(m.extracted_text),
                version: Number(m.publication_no),
              }
            : null,
        });
      }
    const read = async (publicOnly: boolean) =>
      (
        await this.c.query<FAQ>(
          `SELECT DISTINCT ON (id) id,revision,state,question,explanation,topic,pins FROM zhiban_tutor.knowledge_revisions
    WHERE tenant_id=$1 AND offering_id=$2 ${publicOnly ? "AND state<>'DRAFT'" : ''} ORDER BY id DESC, revision DESC`,
          args,
        )
      ).rows;
    const published = (await read(true)).filter((f) => f.state === 'PUBLISHED');
    const latest = manage ? await read(false) : [];
    const fingerprint = digest([
      access.offering.course_id,
      access.enrollmentId ?? null,
      access.teacherRole,
      manage,
      policy?.revision ?? null,
      outline?.publication_no ?? null,
      refs.map((r) => r.pin),
      published.map((f) => [f.id, f.revision]),
      latest.map((f) => [f.id, f.revision]),
    ]);
    return {
      refs,
      chapters,
      enrollmentId: access.enrollmentId,
      open: access.offering.status === 'OPEN',
      manage,
      published,
      latest,
      omitted: used.size - refs.length,
      policy: policy && {
        enabled: !!policy.enabled,
        peerEnabled: !!policy.peer_enabled,
        revision: String(policy.revision),
        guidance: String(policy.guidance),
      },
      fingerprint,
    };
  }
  async collection(a: AcademicActor, o: string, x: Record<string, unknown>, key: string) {
    requireAcademic(x.mode === 'STUDENT' || x.mode === 'TEACHER');
    if (x.action === 'IMPORT') {
      requireAcademic(
        x.mode === 'TEACHER' &&
          Object.keys(x).sort().join(',') === 'action,anchor,from,id,mode,revision,task,type',
      );
      const from = academicId(x.from);
      requireAcademic(from !== o);
      const views = new Map<string, Awaited<ReturnType<KnowledgePg['catalog']>>>();
      for (const id of [from, o].sort()) {
        const catalog = await this.catalog(a, id, 'TEACHER');
        requireAcademic(catalog.manage, 'FORBIDDEN');
        views.set(id, catalog);
      }
      const list = await collection(
        this.c,
        a,
        from,
        views.get(from)!,
        { type: 'COLLECTION', mode: 'TEACHER', action: 'LIST' },
        key,
      );
      const r = list.records?.find((r) => r.id === x.id);
      requireAcademic(
        r &&
          !r.stale &&
          r.revision === x.revision &&
          r.state === 'LIVE' &&
          ['UNIT', 'ENGLISH'].includes(r.kind),
        'CONFLICT',
      );
      const { title, text, tag, place, rank } = r.data;
      return collection(
        this.c,
        a,
        o,
        views.get(o)!,
        {
          type: 'COLLECTION',
          mode: 'TEACHER',
          action: 'SAVE',
          id: null,
          revision: 0,
          kind: r.kind,
          anchor: x.anchor,
          data: { title, text, tag, place, rank, page: 1, task: x.task, proof: '' },
        },
        key,
        { from, id: r.id, revision: r.revision },
      );
    }
    return collection(this.c, a, o, await this.catalog(a, o, x.mode), x, key);
  }
  async practice(
    a: AcademicActor,
    o: string,
    v: Record<string, unknown>,
    key: string,
    overview = false,
  ) {
    const { mode, action } = practiceRequest(v);
    const view = await this.catalog(a, o, mode);
    const teacher = mode === 'TEACHER';
    requireAcademic(teacher ? view.manage : view.enrollmentId && view.open, 'FORBIDDEN');
    const args = [a.tenantId, o];
    const since = teacher
      ? null
      : (
          await this.c.query(
            'SELECT valid_from FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 AND membership_id=$4 FOR SHARE',
            [...args, view.enrollmentId, a.membershipId],
          )
        ).rows[0]?.valid_from;
    requireAcademic(teacher || since != null, 'FORBIDDEN');
    const units = view.chapters.flatMap((ch) =>
      ch.units
        .filter((u) => u.kind === 'ACTIVITY' && !u.progress)
        .map((u) => ({ id: u.target, ch })),
    );
    const rows = (
      await this.c.query(
        `SELECT a.id,a.published_version AS version,av.title,q.content,l.revision AS link,l.pin,l.cause,l.enabled,l.activity_version,
      e.snapshot,e.revision, past.errors,past.samples FROM zhiban_learning.activities a
      JOIN zhiban_learning.quiz_definitions d ON d.tenant_id=a.tenant_id AND d.activity_id=a.id
      JOIN zhiban_learning.quiz_versions q ON q.tenant_id=a.tenant_id AND q.activity_id=a.id AND q.version=a.published_version
      JOIN zhiban_learning.activity_versions av ON (av.tenant_id,av.activity_id,av.version)=(q.tenant_id,q.activity_id,q.version)
      LEFT JOIN LATERAL (SELECT * FROM zhiban_learner.goal_links WHERE tenant_id=$1 AND offering_id=$2 AND activity_id=a.id ORDER BY revision DESC LIMIT 1) l ON true
      LEFT JOIN LATERAL (SELECT revision,snapshot FROM zhiban_learner.goal_evidence WHERE tenant_id=$1 AND offering_id=$2 AND activity_id=a.id AND link_revision=l.revision AND membership_id=$4 AND enrollment_id=$5 AND enrolled_at=$6 ORDER BY revision DESC LIMIT 1) e ON true
      LEFT JOIN LATERAL (
       SELECT count(*)::int errors,jsonb_agg(z.step || jsonb_build_object('seq',z.revision) ORDER BY z.revision DESC) FILTER (WHERE z.n<=100 AND NOT $7) samples FROM (
       SELECT revision, snapshot->'steps'->-1 step,row_number() OVER(ORDER BY revision DESC) n
       FROM zhiban_learner.goal_evidence WHERE tenant_id=$1 AND offering_id=$2 AND activity_id=a.id AND link_revision=l.revision AND membership_id=$4 AND enrollment_id=$5 AND enrolled_at=$6 AND action='ANSWER' AND snapshot->'steps'->-1->>'correct'='false') z
      ) past ON true
      WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.id=ANY($3::uuid[]) AND d.mode='PRACTICE' AND a.status='PUBLISHED' AND av.deadline_at IS NULL ORDER BY a.id FOR SHARE OF a`,
        [
          ...args,
          units.map((u) => u.id),
          a.membershipId,
          view.enrollmentId ?? null,
          since,
          overview,
        ],
      )
    ).rows;
    // Only a learner's explicit review screen may request their own per-attempt labels.
    const tags = new Map<string, string>();
    if (!overview && !teacher && action === 'LIST' && v.withTags === true) {
      const { rows: labels } = await this.c.query(
        `SELECT anchor,data->>'attemptKey' AS attempt,data->>'tag' AS tag FROM zhiban_learner.collection
        WHERE tenant_id=$1 AND offering_id=$2 AND owner_id=$3 AND enrollment_id=$4 AND enrolled_at=$5
        AND kind='CORRECTION' AND state<>'REMOVED'`,
        [...args, a.membershipId, view.enrollmentId, since],
      );
      for (const label of labels) tags.set(label.anchor + '/' + label.attempt, label.tag);
    }
    const paths = [];
    for (const r of rows) {
      if (action !== 'LIST' && v.id !== r.id) continue;
      const chapter = units.find((u) => u.id === r.id)!.ch;
      const refs = view.refs
        .filter(
          (ref) =>
            ref.chapterId === chapter.id &&
            ref.objective &&
            !chapter.units.find((u) => u.target === ref.id)?.progress,
        )
        .map((ref) => ({
          pin: ref.pin,
          id: ref.id,
          title: chapter.units.find((u) => u.target === ref.id)?.title,
        }));
      const qs: Question[] = r.content.questions;
      const ready = eligible(qs) && !!refs.length;
      const enabled =
        ready &&
        !!r.enabled &&
        r.activity_version === r.version &&
        refs.some((ref) => ref.pin === r.pin);
      const link = r.link ?? 0,
        revision = r.revision ?? 0;
      const base = {
        id: r.id,
        version: r.version,
        title: r.title,
        link,
        chapter: chapter.title,
        objective: chapter.studyPlan?.objective,
        pin: enabled ? r.pin : null,
      };
      if (action === 'LINK') {
        requireAcademic(
          ready &&
            refs.some((ref) => ref.pin === v.pin) &&
            v.version === r.version &&
            link === v.link,
          'CONFLICT',
        );
        await this.c.query(
          'INSERT INTO zhiban_learner.goal_links VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [...args, r.id, r.version, v.pin, link + 1, v.enabled, v.cause, a.membershipId, a.now],
        );
        return { ok: true };
      }
      if (teacher) {
        paths.push({
          ...base,
          ready,
          refs,
          enabled,
          cause: r.cause,
          prompts: qs.slice(0, 4).map((q) => q.question),
        });
        continue;
      }
      if (!enabled) continue;
      const e: Evidence = r.snapshot ?? emptyEvidence();
      if (action !== 'LIST') {
        requireAcademic(v.link === link && v.version === r.version && v.pin === r.pin, 'CONFLICT');
        const intent = digest([o, view.enrollmentId, since, v]);
        const prior = (
          await this.c.query(
            'SELECT intent FROM zhiban_learner.goal_evidence WHERE tenant_id=$1 AND membership_id=$2 AND command_key=$3',
            [a.tenantId, a.membershipId, key],
          )
        ).rows[0];
        if (prior) {
          requireAcademic(prior.intent === intent, 'CONFLICT');
          return { ok: true };
        }
        requireAcademic(v.revision === revision, 'CONFLICT');
        const snapshot = advance(e, qs, action, v.value, a.now);
        await this.c.query(
          'INSERT INTO zhiban_learner.goal_evidence VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
          [
            ...args,
            r.id,
            link,
            a.membershipId,
            view.enrollmentId,
            since,
            revision + 1,
            key,
            intent,
            action,
            JSON.stringify(snapshot),
            a.now,
          ],
        );
        return { ok: true };
      }
      const i = e.steps.length;
      const next =
        i < 3 || (i >= 3 && e.reviewAt && !e.paused && e.reviewAt <= a.now)
          ? qs[reviewIndex(e)]
          : null;
      paths.push({
        ...base,
        revision,
        summary: { ...describe(e), errors: r.errors },
        mistakes: (r.samples ?? []).map((s: Evidence['steps'][number] & { seq: number }) => {
          const q = qs.find((q) => q.id === s.question)!;
          return {
            text: q.question,
            choice: q.options![s.choice].label,
            at: s.at,
            seq: s.seq,
            ...(v.withTags === true && !overview
              ? { recordedCause: tags.get([r.pin, r.id, link, s.seq].join('/')) ?? null }
              : {}),
            phase: phases[qs.indexOf(q)],
          };
        }),
        cause: i && !e.steps[0].correct ? r.cause : null,
        evidence: e,
        history: e.steps.map((s) => {
          const q = qs.find((q) => q.id === s.question)!;
          return { text: q.question, choice: q.options![s.choice].label };
        }),
        question: next
          ? { text: next.question, options: next.options!.map((opt) => opt.label) }
          : null,
      });
    }
    requireAcademic(action === 'LIST', 'CONFLICT');
    return { paths, causes, phases };
  }
  async edit(a: AcademicActor, o: string, x: Editorial, key: string, allowed: Set<string>) {
    const view = await this.catalog(a, o, 'TEACHER');
    requireAcademic(view.manage, 'FORBIDDEN');
    const intent = digest([o, x]);
    const prior = (
      await this.c.query(
        'SELECT id,revision,state,intent FROM zhiban_tutor.knowledge_revisions WHERE tenant_id=$1 AND author_id=$2 AND command_key=$3',
        [a.tenantId, a.membershipId, key],
      )
    ).rows[0];
    if (prior) {
      requireAcademic(prior.intent === intent, 'CONFLICT');
      return { id: prior.id, revision: prior.revision, state: prior.state };
    }
    const old = view.latest.find((f) => f.id === x.id);
    requireAcademic(!x.id || old?.revision === x.revision, 'CONFLICT');
    const data = { question: x.question, explanation: x.explanation, topic: x.topic, pins: x.pins };
    if (x.action !== 'SAVE') {
      requireAcademic(
        old &&
          old.question === x.question &&
          old.topic === x.topic &&
          old.explanation === x.explanation &&
          digest(old.pins) === digest(x.pins),
        'CONFLICT',
      );
      requireAcademic(
        x.action === 'WITHDRAW' ? old.state !== 'WITHDRAWN' : old.state === 'DRAFT',
        'INVALID_STATE',
      );
    }
    if (x.action !== 'WITHDRAW') {
      requireAcademic(!risky([x.question, x.explanation, x.topic].join(' ')));
      requireAcademic(
        x.pins.every((p) => allowed.has(p) && view.refs.some((r) => r.pin === p)),
        'CONFLICT',
      );
    }
    const id = x.id ?? v7(),
      revision = x.revision + 1,
      state = x.action === 'SAVE' ? 'DRAFT' : x.action === 'PUBLISH' ? 'PUBLISHED' : 'WITHDRAWN';
    await this.c.query(
      'INSERT INTO zhiban_tutor.knowledge_revisions VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      [
        a.tenantId,
        o,
        id,
        revision,
        state,
        data.question,
        data.explanation,
        data.topic,
        JSON.stringify(data.pins),
        a.membershipId,
        a.now,
        key,
        intent,
      ],
    );
    return { id, revision, state };
  }
}
