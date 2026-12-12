import { createHmac, randomBytes } from 'node:crypto';
import { v7 } from 'uuid';
import type { PoolClient, QueryResultRow } from 'pg';
import {
  AcademicError,
  academicStudent,
  requireAcademic,
  type AcademicActor,
} from '../../../domain/academic/model';
import { pblDigest } from '../../../domain/pbl/model';
import {
  summarizeStudy,
  surveyTotal,
  studyCsv,
  type StudyCommand,
  type StudyEvidence,
  type StudyItem,
} from '../../../domain/pbl/study';
import { LearningPgTransaction } from '../../learning/postgres/transaction';
type Row = QueryResultRow;
const teacherCommands = [
  'CREATE_STUDY',
  'SET_STUDY_PHASE',
  'SET_STUDY_ARM',
  'REVIEW_STUDY',
  'EXPORT_STUDY',
];
export class PblStudyPg {
  constructor(private readonly c: PoolClient) {}
  private async rows(sql: string, args: unknown[] = []) {
    return (await this.c.query(sql, args)).rows;
  }
  private async scope(a: AcademicActor, o: string, id: string, write = false) {
    const [base] = await this.rows(
      'SELECT project_id FROM zhiban_pbl.groups WHERE tenant_id=$1 AND offering_id=$2 AND id=$3',
      [a.tenantId, o, id],
    );
    requireAcademic(base, 'NOT_FOUND');
    await this.c.query(
      'SELECT id FROM zhiban_pbl.projects WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 ' +
        (write ? 'FOR UPDATE' : 'FOR SHARE'),
      [a.tenantId, o, base.project_id],
    );
    const [g] = await this.rows(
      'SELECT * FROM zhiban_pbl.groups WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 ' +
        (write ? 'FOR UPDATE' : 'FOR SHARE'),
      [a.tenantId, o, id],
    );
    requireAcademic(g, 'NOT_FOUND');
    return g;
  }
  private async access(a: AcademicActor, o: string) {
    try {
      return await new LearningPgTransaction(this.c).access(a, o);
    } catch (e) {
      if (!(e instanceof AcademicError) || e.code !== 'FORBIDDEN') throw e;
      requireAcademic(academicStudent(a), 'FORBIDDEN');
      return null;
    }
  }
  private async studies(a: AcademicActor, o: string, p: string) {
    return this.rows(
      "SELECT * FROM zhiban_pbl.events WHERE tenant_id=$1 AND offering_id=$2 AND project_id=$3 AND action='CREATE_STUDY' ORDER BY id DESC",
      [a.tenantId, o, p],
    );
  }
  private async head(a: AcademicActor, o: string, p: string, id: string) {
    const events = await this.rows(
      "SELECT * FROM zhiban_pbl.events WHERE tenant_id=$1 AND offering_id=$2 AND project_id=$3 AND facts->>'study'=$4 ORDER BY id",
      [a.tenantId, o, p, id],
    );
    requireAcademic(events[0]?.action === 'CREATE_STUDY' && events[0].id === id, 'NOT_FOUND');
    const phases = events.filter((e) => e.action === 'SET_STUDY_PHASE'),
      phase = phases.at(-1)?.facts.phase ?? 'PRE';
    return {
      events,
      creation: events[0],
      phase,
      phaseRevision: String(1 + phases.length),
      revision: String(events.length),
      activeAt: phases.find((e) => e.facts.phase === 'ACTIVE')?.created_at ?? null,
      closedAt:
        phases.find((e) => ['CLOSED', 'CANCELLED'].includes(e.facts.phase))?.created_at ?? null,
    };
  }
  private publicStudy(h: Awaited<ReturnType<PblStudyPg['head']>>) {
    const f = h.creation.facts;
    return {
      id: h.creation.id,
      title: f.title,
      purpose: f.purpose,
      invitation: f.invitation,
      instrument: f.instrument,
      items: f.items,
      instrumentDigest: f.instrumentDigest,
      phase: h.phase,
      phaseRevision: h.phaseRevision,
      revision: h.revision,
    };
  }
  private participant(h: Awaited<ReturnType<PblStudyPg['head']>>, a: AcademicActor) {
    const consent = h.events.find(
      (e) => e.action === 'STUDY_CONSENT' && e.actor_id === a.membershipId,
    );
    const personal = consent
      ? h.events.filter(
          (e) =>
            e.facts.enrollment === consent.facts.enrollment &&
            ['STUDY_CONSENT', 'STUDY_SURVEY', 'STUDY_WITHDRAW'].includes(e.action),
        )
      : [];
    return {
      consent,
      personal,
      revision: String(personal.length),
      withdrawn: personal.some((e) => e.action === 'STUDY_WITHDRAW'),
    };
  }
  private code(seed: string, value: string, prefix = 'P') {
    return prefix + createHmac('sha256', seed).update(value).digest('hex').slice(0, 20);
  }
  private async dataset(
    a: AcademicActor,
    o: string,
    p: string,
    h: Awaited<ReturnType<PblStudyPg['head']>>,
  ) {
    const [clock] = await this.rows(
      'SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now',
    );
    const asOf = Number(h.closedAt ?? clock.now),
      seed = h.creation.facts.seed;
    const consents = h.events.filter((e) => e.action === 'STUDY_CONSENT');
    const withdrawn = new Set(
      h.events.filter((e) => e.action === 'STUDY_WITHDRAW').map((e) => e.facts.enrollment),
    );
    const rows: StudyEvidence[] = [];
    const sources: unknown[] = [];
    for (const consent of consents.filter(
      (e) => !withdrawn.has(e.facts.enrollment) && h.phase !== 'CANCELLED',
    )) {
      const enrollment = consent.facts.enrollment;
      const surveys = h.events.filter(
        (e) => e.action === 'STUDY_SURVEY' && e.facts.enrollment === enrollment,
      );
      const pre = surveys.filter((e) => e.facts.stage === 'PRE').at(-1),
        post = surveys.filter((e) => e.facts.stage === 'POST').at(-1);
      const works =
        h.activeAt === null
          ? []
          : await this.rows(
              `SELECT s.id,s.group_id,s.submitted_at::text,e.version::text AS grade_version,e.score FROM zhiban_pbl.submissions s
        LEFT JOIN LATERAL(SELECT version,score FROM zhiban_pbl.evaluations WHERE tenant_id=s.tenant_id AND submission_id=s.id AND published_at<=$6 ORDER BY version DESC LIMIT 1)e ON true
        WHERE s.tenant_id=$1 AND s.offering_id=$2 AND s.project_id=$3 AND s.members @> $4::jsonb AND s.submitted_at>=$5 AND s.submitted_at<=$6 ORDER BY s.id`,
              [
                a.tenantId,
                o,
                p,
                JSON.stringify([{ membershipId: consent.actor_id, enrollmentId: enrollment }]),
                h.creation.created_at,
                asOf,
              ],
            );
      const support =
        h.activeAt === null
          ? []
          : await this.rows(
              `SELECT e.id FROM zhiban_pbl.events e JOIN zhiban_pbl.events r ON r.tenant_id=e.tenant_id AND r.id::text=e.facts->>'request' AND r.action='REQUEST_SUPPORT'
        WHERE e.tenant_id=$1 AND e.offering_id=$2 AND e.project_id=$3 AND r.actor_id=$4 AND r.facts->>'enrollmentId'=$5 AND e.created_at>=$6 AND e.created_at<=$7 AND (e.action='REPLY_SUPPORT' OR (e.action='CHOOSE_SUPPORT' AND e.facts->>'choice'='ACCEPT'))`,
              [a.tenantId, o, p, consent.actor_id, enrollment, h.activeAt, asOf],
            );
      const [member] = await this.rows(
        'SELECT m.active,m.group_id,g.membership_revision::text FROM zhiban_pbl.members m JOIN zhiban_pbl.groups g ON g.tenant_id=m.tenant_id AND g.id=m.group_id WHERE m.tenant_id=$1 AND m.project_id=$2 AND m.membership_id=$3 AND m.enrollment_id=$4 AND m.active',
        [a.tenantId, p, consent.actor_id, enrollment],
      );
      const [enrollmentState] = await this.rows(
        'SELECT status,valid_until FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND id=$2',
        [a.tenantId, enrollment],
      );
      const laterWorks = works.filter((w) => Number(w.submitted_at) >= Number(h.activeAt));
      const latest = laterWorks.at(-1);
      rows.push({
        code: this.code(seed, enrollment),
        group: this.code(seed, consent.group_id, 'G'),
        arm: consent.facts.arm,
        pre: pre?.facts.total ?? null,
        post: post?.facts.total ?? null,
        submitted: laterWorks.length > 0,
        firstScore: works[0]?.id !== latest?.id ? (works[0]?.score ?? null) : null,
        latestScore: latest?.score ?? null,
        supportRecords: support.length,
        courseWithdrawn:
          enrollmentState?.status === 'WITHDRAWN' && Number(enrollmentState.valid_until) <= asOf,
        membershipChanged:
          !member ||
          member.group_id !== consent.group_id ||
          member.membership_revision !== consent.facts.membershipRevision,
      });
      sources.push([
        consent.id,
        pre?.id ?? null,
        post?.id ?? null,
        works.map((w) => [w.id, w.grade_version]),
        support.map((e) => e.id),
      ]);
    }
    rows.sort((x, y) => x.code.localeCompare(y.code));
    const summary = summarizeStudy(rows);
    return {
      asOf,
      rows,
      summary,
      withdrawn: withdrawn.size,
      consented: consents.length,
      datasetDigest: pblDigest({
        study: h.creation.id,
        phase: h.phase,
        instrument: h.creation.facts.instrumentDigest,
        rows,
        sources,
        withdrawn: [...withdrawn].sort(),
      }),
    };
  }
  async read(a: AcademicActor, o: string, id: string, study: string | null, after: string | null) {
    const access = await this.access(a, o),
      teacher = access?.mode === 'TEACHER',
      g = await this.scope(a, o, id);
    const studies = await this.studies(a, o, g.project_id);
    if (!study && !access) {
      for (const candidate of studies) {
        const prior = await this.head(a, o, g.project_id, candidate.id);
        if (this.participant(prior, a).consent) {
          study = candidate.id;
          break;
        }
      }
    }
    if (!study) study = studies[0]?.id ?? null;
    if (!study) {
      requireAcademic(access, 'FORBIDDEN');
      return {
        mode: teacher ? 'TEACHER' : 'STUDENT',
        studies: [],
        projectRevision: '0',
        study: null,
      };
    }
    const h = await this.head(a, o, g.project_id, study),
      participant = this.participant(h, a);
    if (!teacher && !access) requireAcademic(participant.consent, 'FORBIDDEN');
    const [member] = access?.enrollmentId
      ? await this.rows(
          'SELECT 1 FROM zhiban_pbl.members m JOIN zhiban_academic.enrollments e ON e.tenant_id=m.tenant_id AND e.id=m.enrollment_id WHERE m.tenant_id=$1 AND m.group_id=$2 AND m.membership_id=$3 AND m.enrollment_id=$4 AND m.active AND m.joined_at>=e.valid_from',
          [a.tenantId, g.id, a.membershipId, access.enrollmentId],
        )
      : [];
    const arms = h.events.filter((e) => e.action === 'SET_STUDY_ARM' && e.group_id === g.id),
      arm = arms.at(-1);
    const common = {
      mode: teacher ? 'TEACHER' : 'STUDENT',
      studies: (access ? studies : [h.creation]).map((e) => ({ id: e.id, title: e.facts.title })),
      projectRevision: String(studies.length),
      study: this.publicStudy(h),
      arm: arm
        ? {
            arm: arm.facts.arm,
            revision: String(arms.length),
            current: arm.facts.membershipRevision === String(g.membership_revision),
          }
        : null,
    };
    if (!teacher)
      return {
        ...common,
        participant: {
          consented: !!participant.consent,
          assignedArm: participant.consent?.facts.arm ?? null,
          withdrawn: participant.withdrawn,
          revision: participant.revision,
          code: participant.consent
            ? this.code(h.creation.facts.seed, participant.consent.facts.enrollment)
            : null,
          canJoin:
            !!member &&
            access?.offering.status === 'OPEN' &&
            h.phase === 'PRE' &&
            !participant.consent &&
            arm?.facts.membershipRevision === String(g.membership_revision),
          canAnswer:
            !!member &&
            access?.offering.status === 'OPEN' &&
            !participant.withdrawn &&
            !!participant.consent &&
            participant.consent.facts.enrollment === access?.enrollmentId,
          answers: participant.withdrawn
            ? []
            : participant.personal
                .filter((e) => e.action === 'STUDY_SURVEY')
                .map((e) => ({
                  stage: e.facts.stage,
                  answers: e.facts.answers,
                  total: e.facts.total,
                  at: String(e.created_at),
                })),
        },
      };
    const data = await this.dataset(a, o, g.project_id, h),
      lastReview = h.events.filter((e) => e.action === 'REVIEW_STUDY').at(-1);
    const start = after ? data.rows.findIndex((r) => r.code === after) + 1 : 0;
    requireAcademic(!after || start > 0, 'INVALID_INPUT');
    return {
      ...common,
      ...data,
      rows: data.rows.slice(start, start + 20),
      next: data.rows.length > start + 20 ? data.rows[start + 19].code : null,
      review: lastReview
        ? {
            message: lastReview.facts.message,
            at: String(lastReview.created_at),
            stale: lastReview.facts.datasetDigest !== data.datasetDigest,
          }
        : null,
    };
  }
  async execute(a: AcademicActor, o: string, c: StudyCommand, key: string) {
    const access = await this.access(a, o),
      teacher = teacherCommands.includes(c.type);
    if (teacher) requireAcademic(access?.mode === 'TEACHER', 'FORBIDDEN');
    else requireAcademic(academicStudent(a), 'FORBIDDEN');
    const t = a.tenantId;
    await this.c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`pbl:${t}:${key}`]);
    const g = await this.scope(a, o, c.id, true);
    const studies = await this.studies(a, o, g.project_id);
    const h = c.type === 'CREATE_STUDY' ? null : await this.head(a, o, g.project_id, c.study);
    const participant = h ? this.participant(h, a) : null;
    if (!teacher) {
      if (c.type === 'STUDY_WITHDRAW') requireAcademic(participant?.consent, 'NOT_FOUND');
      else {
        requireAcademic(access?.mode === 'STUDENT', 'FORBIDDEN');
        requireAcademic(access.offering.status === 'OPEN', 'INVALID_STATE');
        const [member] = await this.rows(
          'SELECT 1 FROM zhiban_pbl.members m JOIN zhiban_academic.enrollments e ON e.tenant_id=m.tenant_id AND e.id=m.enrollment_id WHERE m.tenant_id=$1 AND m.group_id=$2 AND m.membership_id=$3 AND m.enrollment_id=$4 AND m.active AND m.joined_at>=e.valid_from',
          [t, g.id, a.membershipId, access.enrollmentId],
        );
        requireAcademic(member, 'FORBIDDEN');
        if (participant?.consent)
          requireAcademic(
            participant.consent.facts.enrollment === access.enrollmentId,
            'FORBIDDEN',
          );
      }
    }
    const digest = pblDigest([o, c]),
      [prior] = await this.rows(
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
      if (c.type === 'EXPORT_STUDY') {
        requireAcademic(h!.phase !== 'CANCELLED', 'INVALID_STATE');
        const data = await this.dataset(a, o, g.project_id, h!);
        requireAcademic(data.datasetDigest === c.datasetDigest, 'CONFLICT');
        return {
          ...prior.result,
          download: { name: 'study-' + h!.creation.id + '.csv', text: studyCsv(data.rows) },
        };
      }
      return prior.result;
    }
    const event = v7();
    let facts: Row;
    let download: Row | undefined;
    if (c.type === 'CREATE_STUDY') {
      requireAcademic(access?.offering.status === 'OPEN', 'INVALID_STATE');
      requireAcademic(c.revision === String(studies.length), 'CONFLICT');
      if (studies.length) {
        const current = await this.head(a, o, g.project_id, studies[0].id);
        requireAcademic(['CLOSED', 'CANCELLED'].includes(current.phase), 'INVALID_STATE');
      }
      facts = {
        ...c,
        study: event,
        seed: randomBytes(32).toString('hex'),
        instrumentDigest: pblDigest([c.instrument, c.items]),
      };
    } else {
      facts = { study: c.study };
      if (teacher) requireAcademic(c.revision === h!.revision, 'CONFLICT');
      if (c.type === 'SET_STUDY_PHASE') {
        const next: Record<string, string> = { PRE: 'ACTIVE', ACTIVE: 'POST', POST: 'CLOSED' };
        requireAcademic(
          c.phase === next[h!.phase] ||
            (c.phase === 'CANCELLED' && !['CLOSED', 'CANCELLED'].includes(h!.phase)),
          'INVALID_STATE',
        );
        facts.phase = c.phase;
      } else if (c.type === 'SET_STUDY_ARM') {
        requireAcademic(h!.phase === 'PRE', 'INVALID_STATE');
        const consent = h!.events.find((e) => e.action === 'STUDY_CONSENT' && e.group_id === g.id);
        requireAcademic(!consent || consent.facts.arm === c.arm, 'INVALID_STATE');
        facts = { ...facts, arm: c.arm, membershipRevision: String(g.membership_revision) };
      } else if (c.type === 'STUDY_CONSENT') {
        requireAcademic(c.revision === h!.phaseRevision, 'CONFLICT');
        requireAcademic(h!.phase === 'PRE' && !participant!.consent, 'INVALID_STATE');
        const arms = h!.events.filter((e) => e.action === 'SET_STUDY_ARM' && e.group_id === g.id),
          arm = arms.at(-1);
        requireAcademic(
          arm &&
            c.armRevision === String(arms.length) &&
            arm.facts.membershipRevision === String(g.membership_revision),
          'CONFLICT',
        );
        facts = {
          ...facts,
          enrollment: access!.enrollmentId,
          arm: arm.facts.arm,
          membershipRevision: String(g.membership_revision),
          invitationDigest: pblDigest(h!.creation.facts.invitation),
        };
      } else if (c.type === 'STUDY_WITHDRAW' || c.type === 'STUDY_SURVEY') {
        requireAcademic(participant!.consent && !participant!.withdrawn, 'INVALID_STATE');
        requireAcademic(c.revision === participant!.revision, 'CONFLICT');
        facts.enrollment = participant!.consent.facts.enrollment;
        if (c.type === 'STUDY_SURVEY') {
          requireAcademic(h!.phase === c.stage, 'INVALID_STATE');
          facts = {
            ...facts,
            stage: c.stage,
            answers: c.answers,
            total: surveyTotal(h!.creation.facts.items as StudyItem[], c.answers),
          };
        }
      } else if (c.type === 'EXPORT_STUDY' || c.type === 'REVIEW_STUDY') {
        if (c.type === 'EXPORT_STUDY') requireAcademic(h!.phase !== 'CANCELLED', 'INVALID_STATE');
        const data = await this.dataset(a, o, g.project_id, h!);
        requireAcademic(data.datasetDigest === c.datasetDigest, 'CONFLICT');
        facts.datasetDigest = data.datasetDigest;
        if (c.type === 'REVIEW_STUDY') facts.message = c.message;
        else download = { name: 'study-' + h!.creation.id + '.csv', text: studyCsv(data.rows) };
      }
    }
    const [clock] = await this.rows(
      'SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now',
    );
    const result = { id: event, study: facts.study };
    await this.c.query('INSERT INTO zhiban_pbl.events VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
      t,
      event,
      o,
      g.project_id,
      g.id,
      a.membershipId,
      c.type,
      JSON.stringify(facts),
      clock.now,
    ]);
    await this.c.query('INSERT INTO zhiban_pbl.commands VALUES($1,$2,$3,$4,$5,$6,$7)', [
      t,
      key,
      o,
      a.membershipId,
      digest,
      JSON.stringify(result),
      clock.now,
    ]);
    return { ...result, ...(download ? { download } : {}) };
  }
}
