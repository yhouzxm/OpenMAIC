import { protocol, type Protocol } from './observation';
import { academicId, academicRevision, requireAcademic } from '../academic/model';
import { discussionText } from '../discussion/model';
import { exact } from '../quiz/model';

export const studyTypes = [
  'CREATE_STUDY',
  'SET_STUDY_PHASE',
  'SET_STUDY_ARM',
  'STUDY_CONSENT',
  'STUDY_DECLINE',
  'STUDY_SURVEY',
  'STUDY_MOMENT',
  'STUDY_WITHDRAW',
  'REVIEW_STUDY',
  'EXPORT_STUDY',
] as const;
export function isStudyType(type: unknown) {
  return studyTypes.includes(type as (typeof studyTypes)[number]);
}
export interface StudyItem {
  id: string;
  prompt: string;
  reverse: boolean;
}
export type StudyCommand =
  | {
      type: 'STUDY_MOMENT';
      id: string;
      study: string;
      revision: string;
      sample: string;
      confirmed: true;
    }
  | {
      type: 'CREATE_STUDY';
      id: string;
      revision: string;
      title: string;
      purpose: string;
      invitation: string;
      instrument: string;
      items: StudyItem[];
      plan?: Protocol;
      moments?: boolean;
    }
  | {
      type: 'SET_STUDY_PHASE';
      id: string;
      study: string;
      revision: string;
      phase: 'ACTIVE' | 'POST' | 'CLOSED' | 'CANCELLED';
    }
  | { type: 'SET_STUDY_ARM'; id: string; study: string; revision: string; arm: 'SUPPORT' | 'USUAL' }
  | {
      type: 'STUDY_CONSENT' | 'STUDY_WITHDRAW' | 'STUDY_DECLINE';
      id: string;
      study: string;
      revision: string;
      armRevision?: string;
    }
  | {
      type: 'STUDY_SURVEY';
      id: string;
      study: string;
      revision: string;
      stage: 'PRE' | 'POST';
      answers: Record<string, number>;
    }
  | {
      type: 'REVIEW_STUDY';
      id: string;
      study: string;
      revision: string;
      datasetDigest: string;
      message: string;
    }
  | { type: 'EXPORT_STUDY'; id: string; study: string; revision: string; datasetDigest: string };
export function studyCommand(input: Record<string, unknown>): StudyCommand {
  const type = input.type;
  requireAcademic(isStudyType(type));
  const fields: Record<string, string[]> = {
    CREATE_STUDY: [
      'title',
      'purpose',
      'invitation',
      'instrument',
      'items',
      ...(Object.hasOwn(input, 'moments') ? ['moments'] : []),
      ...(Object.hasOwn(input, 'plan') ? ['plan'] : []),
    ],
    STUDY_DECLINE: ['study', 'armRevision'],
    SET_STUDY_PHASE: ['study', 'phase'],
    SET_STUDY_ARM: ['study', 'arm'],
    STUDY_CONSENT: ['study', 'armRevision'],
    STUDY_WITHDRAW: ['study'],
    STUDY_MOMENT: ['study', 'sample', 'confirmed'],
    STUDY_SURVEY: ['study', 'stage', 'answers'],
    REVIEW_STUDY: ['study', 'datasetDigest', 'message'],
    EXPORT_STUDY: ['study', 'datasetDigest'],
  };
  exact(input, ['type', 'id', 'revision', ...fields[type as string]]);
  academicId(input.id);
  if (type === 'STUDY_MOMENT') {
    academicId(input.sample);
    requireAcademic(input.confirmed === true);
  }
  if (type === 'CREATE_STUDY') {
    if (Object.hasOwn(input, 'moments'))
      requireAcademic(
        typeof input.moments === 'boolean' && (!input.moments || Object.hasOwn(input, 'plan')),
      );
    requireAcademic(
      typeof input.revision === 'string' && /^(0|[1-9][0-9]{0,14})$/.test(input.revision),
    );
    requireAcademic(
      Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 20,
    );
    const items = input.items.map((item) => {
      exact(item, ['id', 'prompt', 'reverse']);
      requireAcademic(
        typeof item.id === 'string' &&
          /^q[1-9][0-9]?$/.test(item.id) &&
          typeof item.reverse === 'boolean',
      );
      return { id: item.id, prompt: discussionText(item.prompt, 300), reverse: item.reverse };
    });
    requireAcademic(new Set(items.map((item) => item.id)).size === items.length);
    return {
      ...input,
      ...(Object.hasOwn(input, 'plan') ? { plan: protocol(input.plan) } : {}),
      title: discussionText(input.title, 120),
      purpose: discussionText(input.purpose, 2000),
      invitation: discussionText(input.invitation, 2000),
      instrument: discussionText(input.instrument, 300),
      items,
    } as StudyCommand;
  }
  academicId(input.study);
  academicRevision(input.revision);
  if (type === 'STUDY_CONSENT' || type === 'STUDY_DECLINE') academicRevision(input.armRevision);
  if (type === 'SET_STUDY_PHASE')
    requireAcademic(['ACTIVE', 'POST', 'CLOSED', 'CANCELLED'].includes(input.phase as string));
  if (type === 'SET_STUDY_ARM') requireAcademic(['SUPPORT', 'USUAL'].includes(input.arm as string));
  if (type === 'STUDY_SURVEY') {
    requireAcademic(['PRE', 'POST'].includes(input.stage as string));
    requireAcademic(
      input.answers && typeof input.answers === 'object' && !Array.isArray(input.answers),
    );
    const values = Object.entries(input.answers);
    requireAcademic(
      values.length >= 1 &&
        values.length <= 20 &&
        values.every(
          ([key, value]) =>
            /^q[1-9][0-9]?$/.test(key) &&
            Number.isInteger(value) &&
            Number(value) >= 1 &&
            Number(value) <= 5,
        ),
    );
  }
  if (type === 'EXPORT_STUDY' || type === 'REVIEW_STUDY')
    requireAcademic(
      typeof input.datasetDigest === 'string' && /^[a-f0-9]{64}$/.test(input.datasetDigest),
    );
  return {
    ...input,
    ...(type === 'REVIEW_STUDY' ? { message: discussionText(input.message, 2000) } : {}),
  } as StudyCommand;
}
export interface StudyEvidence {
  code: string;
  group: string;
  arm: 'SUPPORT' | 'USUAL';
  pre: number | null;
  post: number | null;
  submitted: boolean;
  firstScore: number | null;
  latestScore: number | null;
  supportRecords: number;
  membershipChanged: boolean;
  courseWithdrawn?: boolean;
  observations?: Record<string, string | number | null>;
}
export function surveyTotal(items: StudyItem[], answers: Record<string, number>) {
  requireAcademic(
    Object.keys(answers).length === items.length &&
      items.every((item) => Object.hasOwn(answers, item.id)),
  );
  return items.reduce(
    (sum, item) => sum + (item.reverse ? 6 - answers[item.id] : answers[item.id]),
    0,
  );
}
export function summarizeStudy(rows: StudyEvidence[]) {
  return (['SUPPORT', 'USUAL'] as const).map((arm) => {
    const group = rows.filter((row) => row.arm === arm),
      paired = group.filter((row) => row.pre !== null && row.post !== null);
    const mean = (values: number[]) =>
      values.length
        ? Math.round((values.reduce((sum, n) => sum + n, 0) / values.length) * 100) / 100
        : null;
    return {
      arm,
      participants: group.length,
      clusters: new Set(group.map((r) => r.group)).size,
      pre: group.filter((r) => r.pre !== null).length,
      post: group.filter((r) => r.post !== null).length,
      paired: paired.length,
      preOnly: group.filter((r) => r.pre !== null && r.post === null).length,
      postOnly: group.filter((r) => r.pre === null && r.post !== null).length,
      neither: group.filter((r) => r.pre === null && r.post === null).length,
      meanPre: mean(paired.map((r) => r.pre!)),
      meanPost: mean(paired.map((r) => r.post!)),
      meanChange: mean(paired.map((r) => r.post! - r.pre!)),
      submitted: group.filter((r) => r.submitted).length,
      awaitingGrade: group.filter((r) => r.submitted && r.latestScore === null).length,
      observedSupport: group.filter((r) => r.supportRecords > 0).length,
      membershipChanged: group.filter((r) => r.membershipChanged).length,
      courseWithdrawn: group.filter((r) => r.courseWithdrawn).length,
      gradePairs: group.filter((r) => r.firstScore !== null && r.latestScore !== null).length,
      meanGradeChange: mean(
        group
          .filter((r) => r.firstScore !== null && r.latestScore !== null)
          .map((r) => r.latestScore! - r.firstScore!),
      ),
    };
  });
}
export function studyCsv(rows: StudyEvidence[]) {
  const extra = Object.keys(rows[0]?.observations ?? {});
  const headers = [
    'participant_code',
    'group_code',
    'assigned_arm',
    'pre_total',
    'post_total',
    'paired_change',
    'submitted_work',
    'first_published_score',
    'latest_published_score',
    'support_records',
    'membership_changed',
    'course_withdrawn_in_window',
    ...extra,
  ];
  return (
    '\uFEFF' +
    [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.code,
          r.group,
          r.arm,
          r.pre ?? '',
          r.post ?? '',
          r.pre === null || r.post === null ? '' : r.post - r.pre,
          r.submitted ? 1 : 0,
          r.firstScore ?? '',
          r.latestScore ?? '',
          r.supportRecords,
          r.membershipChanged ? 1 : 0,
          r.courseWithdrawn ? 1 : 0,
          ...extra.map((k) => r.observations?.[k] ?? ''),
        ].join(','),
      ),
    ].join('\r\n') +
    '\r\n'
  );
}

// One complete response per consenting participant per wave, with the frozen item keys.
// Never pool pre/post records, impute missing items or expose individual item scores.
export function instrumentCheck(items: StudyItem[], responses: Record<string, number>[]) {
  const values = responses
    .filter(
      (r) =>
        Object.keys(r).length === items.length &&
        items.every(
          (i) =>
            Object.hasOwn(r, i.id) && Number.isInteger(r[i.id]) && r[i.id] >= 1 && r[i.id] <= 5,
        ),
    )
    .map((r) => items.map((i) => (i.reverse ? 6 - r[i.id] : r[i.id])));
  if (values.length < 5) return null;
  const ss = (v: number[]) => {
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return v.reduce((a, b) => a + (b - mean) ** 2, 0);
  };
  const spread = items.map((_, i) => ss(values.map((row) => row[i])));
  const total = ss(values.map((row) => row.reduce((a, b) => a + b, 0)));
  const k = items.length;
  return {
    n: values.length,
    constant: spread.filter((s) => s === 0).length,
    alpha:
      k < 2 || total === 0 || spread.includes(0)
        ? null
        : Number(((k / (k - 1)) * (1 - spread.reduce((a, b) => a + b, 0) / total)).toFixed(3)),
  };
}
