import { requireAcademic, academicId } from '../academic/model';
import { gradeQuiz } from '../quiz/fill';
import type { Question } from '../quiz/model';
import { risky } from './knowledge';

export const causes = [
  '概念理解',
  '知识混淆',
  '任务要求',
  '方法步骤',
  '计算或单位',
  '工具操作',
  '情境应用',
  '暂不能确认',
];
export const phases = ['学前自测', '巩固练习', '独立迁移', '延迟自测'];
type Step = {
  question: string;
  choice: number;
  correct: boolean;
  at: number;
  support: string | null;
};
export type Evidence = {
  steps: Step[];
  cause?: string;
  support?: string;
  strategy?: string;
  reflection?: string;
  reviewAt?: number | null;
  paused?: boolean;
  cancelled?: boolean;
  rounds?: number;
};
export const emptyEvidence = (): Evidence => ({ steps: [] });
export function eligible(questions: Question[]) {
  const four = questions.slice(0, 4);
  return (
    four.length === 4 &&
    new Set(four.map((q) => q.question.normalize('NFKC').replace(/\s/g, ''))).size === 4 &&
    four.every(
      (q) =>
        q.type === 'single' &&
        q.options &&
        q.options.length >= 2 &&
        q.answer?.length === 1 &&
        q.options.some((o) => o.value === q.answer?.[0]) &&
        !risky(q.question),
    )
  );
}
export function practiceRequest(v: Record<string, unknown>) {
  const { mode, action } = v;
  requireAcademic(mode === 'STUDENT' || mode === 'TEACHER');
  const fields = ['type', 'mode', 'action'];
  requireAcademic(v.type === 'PRACTICE_PATH' && typeof action === 'string');
  if (action === 'LIST' && Object.hasOwn(v, 'withTags')) {
    requireAcademic(mode === 'STUDENT' && v.withTags === true, 'FORBIDDEN');
    fields.push('withTags');
  }
  if (action !== 'LIST') {
    fields.push('id', 'version', 'pin', 'link');
    academicId(v.id);
    requireAcademic(
      Number.isSafeInteger(v.version) &&
        Number.isSafeInteger(v.link) &&
        typeof v.pin === 'string' &&
        /^[a-f0-9]{64}$/.test(v.pin),
    );
    if (action === 'LINK') {
      requireAcademic(mode === 'TEACHER', 'FORBIDDEN');
      fields.push('cause', 'enabled');
      requireAcademic(
        typeof v.enabled === 'boolean' &&
          causes.includes(String(v.cause)) &&
          typeof v.cause === 'string',
      );
    } else {
      requireAcademic(mode === 'STUDENT', 'FORBIDDEN');
      requireAcademic(
        [
          'STRATEGY',
          'REFLECT',
          'ANSWER',
          'CORRECT',
          'SUPPORT',
          'SCHEDULE',
          'PAUSE',
          'CANCEL',
          'RESTART',
        ].includes(action),
      );
      fields.push('revision', 'value');
      requireAcademic(Number.isSafeInteger(v.revision));
    }
  }
  requireAcademic(Object.keys(v).sort().join() === fields.sort().join());
  return { mode, action } as const;
}
export function advance(
  current: Evidence,
  questions: Question[],
  action: string,
  value: unknown,
  now: number,
): Evidence {
  const e = structuredClone(current);
  const i = e.steps.length;
  if (action === 'ANSWER') {
    requireAcademic(
      i <= 4 &&
        (i !== 1 || e.steps[0].correct || e.cause) &&
        (i < 3 || (e.reviewAt && !e.paused && e.reviewAt <= now)),
      'CONFLICT',
    );
    const q = questions[reviewIndex(e)];
    requireAcademic(typeof value === 'number' && Number.isInteger(value) && q.options?.[value]);
    const result = gradeQuiz([q], { [q.id]: q.options[value].value })[0];
    requireAcademic(result && typeof result.correct === 'boolean', 'INVALID_STATE');
    if (i >= 3) {
      e.steps.length = 3;
      e.rounds = (e.rounds ?? (i === 4 ? 1 : 0)) + 1;
    }
    e.steps.push({
      question: q.id,
      choice: value,
      correct: result.correct,
      at: now,
      support: i === 1 ? (e.support ?? null) : null,
    });
    if (i >= 3) e.reviewAt = null;
  } else if (action === 'CORRECT') {
    requireAcademic(i > 0 && typeof value === 'string' && causes.includes(value));
    if (i === 1 && e.cause !== value) delete e.support;
    e.cause = value;
  } else if (action === 'STRATEGY' || action === 'REFLECT') {
    requireAcademic(action === 'STRATEGY' || i >= 3, 'CONFLICT');
    requireAcademic(
      typeof value === 'string' && value.length <= 300 && !/[\u0000-\u001f\u007f]/u.test(value),
    );
    const field = action === 'STRATEGY' ? 'strategy' : 'reflection';
    if (value.trim()) e[field] = value.trim();
    else delete e[field];
  } else if (action === 'SUPPORT') {
    requireAcademic(
      i === 1 &&
        typeof value === 'string' &&
        [
          '基础讲解',
          '专业讲解',
          '生活案例',
          '岗位情境',
          '分层提示',
          '完整示例',
          '独立练习',
          '进阶挑战',
        ].includes(value),
    );
    e.support = value;
  } else if (action === 'RESTART') {
    requireAcademic(i >= 3 && !e.reviewAt && value === null, 'CONFLICT');
    return emptyEvidence();
  } else {
    requireAcademic(i >= 3, 'CONFLICT');
    if (action === 'SCHEDULE') {
      requireAcademic(
        typeof value === 'number' &&
          Number.isSafeInteger(value) &&
          value % 60000 === 0 &&
          value > now &&
          value <= now + 366 * 86400000,
      );
      e.reviewAt = value;
      delete e.cancelled;
      e.paused = false;
    } else if (action === 'PAUSE') {
      requireAcademic(e.reviewAt && typeof value === 'boolean');
      e.paused = value;
    } else {
      requireAcademic(action === 'CANCEL' && value === null && e.reviewAt);
      e.paused = false;
      e.cancelled = true;
      e.reviewAt = null;
    }
  }
  return e;
}
// First delayed question is unseen. Later dates rotate the same teacher-approved set.
export function reviewIndex(e: Evidence) {
  if (e.steps.length < 4) return e.steps.length;
  return ((e.rounds ?? 1) + 3) % 4;
}
// Prefer the most recent attempt; a past mistake is history, not a current deficit.
export function practiceRoute(e: Evidence) {
  const last = e.steps.at(-1);
  if (!last) return '可先自测，也可跳过练习，直接学习课程。';
  if (e.steps.length === 2) return '下一题换一个情境。先自己判断，再回顾方法，不显示讲解。';
  if (e.steps.length === 1)
    return last.correct
      ? '首题已答对，可以跳过提示，直接巩固。'
      : '请核对自己的思路，可选择困难或暂不判断，再尝试巩固题。';
  if (last.correct) return '本次答对。试着在新情境中应用，也可自行安排延迟复习。';
  return '本次需要巩固。可核对原文，换一种方法重练，或联系教师。';
}
export function describe(e: Evidence) {
  const [pre, practice, transfer, review] = e.steps;
  const status = !pre
    ? '暂无证据'
    : review
      ? review.correct
        ? transfer.correct
          ? '迁移与延迟题均答对'
          : '延迟题答对，迁移仍需复核'
        : '延迟题需巩固'
      : transfer
        ? transfer.correct
          ? '迁移题答对，待延迟复核'
          : '迁移题需巩固'
        : practice
          ? practice.correct
            ? practice.support && practice.support !== '独立练习'
              ? '查看支架后答对巩固题'
              : '巩固题答对'
            : '巩固题需复习'
          : pre.correct
            ? '学前题答对'
            : '学前题需复习';
  return {
    cancelled: !!e.cancelled,
    needsPractice: !e.paused && !e.cancelled && e.steps.at(-1)?.correct === false,
    route: practiceRoute(e),
    status: review
      ? status +
        ' · 第' +
        (e.rounds ?? 1) +
        '次延迟练习，建议' +
        (review.correct ? 7 : 1) +
        '天后复习'
      : status,
    reviewAt: e.paused ? null : (e.reviewAt ?? null),
    paused: !!e.paused,
    stage: e.steps.length,
  };
}
