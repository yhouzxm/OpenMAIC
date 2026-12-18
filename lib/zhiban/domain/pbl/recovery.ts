import { academicId, academicRevision, requireAcademic } from '../academic/model';
import { discussionText } from '../discussion/model';
import { exact } from '../quiz/model';
import type { SupportHistory } from './support-routing';

export const difficulties = [
  'KNOWLEDGE',
  'TIME',
  'METHOD',
  'TOOLS',
  'REQUIREMENTS',
  'TEAM',
  'RESOURCES',
  'OTHER',
];
export function category(value: unknown) {
  requireAcademic(value === null || (typeof value === 'string' && difficulties.includes(value)));
  return value;
}
// Stable identifiers. Each offered intervention is snapshotted with its version and actual instruction.
export const strategies = [
  ['CLARIFY', '目标澄清', 'REQUIREMENTS', 'DIRECTION', '用一句话说清要交什么，列出验收条件。'],
  ['STEPS', '任务拆分', 'TIME', 'DIRECTION', '先完成一项十分钟内可核查的小任务。'],
  ['RECALL', '知识回顾', 'KNOWLEDGE', 'CONCEPT', '回到资料定位一个概念，用自己的话解释。'],
  ['EXAMPLE', '示例讲解', 'RESOURCES', 'CONCEPT', '选一个同类例子，说明哪些条件不同。'],
  ['HINT', '分层提示', 'METHOD', 'TEAM', '先试一个提示，撤去后再解释关键步骤。'],
  ['PRACTICE', '补充练习', 'KNOWLEDGE', 'VERIFY', '改变一个条件再做一次对照练习。'],
  ['VERIFY', '实践指导', 'TOOLS', 'VERIFY', '用模拟记录复核一个假设并注明限制。'],
  ['PLAN', '个人计划调整', 'TIME', 'TIME', '安排一个可执行的时间段，写明暂停时保存什么。'],
  ['TEAM', '异步协作', 'TEAM', 'TEAM', '留下已完成部分、依据和一个待接班问题。'],
  [
    'FEEDBACK',
    '形成性反馈',
    'REQUIREMENTS',
    'QUALITY',
    '对照评价依据，指出要修改的一处并说明原因。',
  ],
  ['RESUME', '学习恢复', 'OTHER', 'HELP', '从上次有依据的作品继续，只处理最小的一步。'],
  ['HUMAN', '教师接手', 'OTHER', null, '向教师说明需要核实的具体环节。'],
].map(([code, name, forCategory, route, goal]) => ({
  code: code!,
  name,
  forCategory,
  route,
  goal,
  edition: 'r5.1',
}));
export const steps = {
  OFFER: '教师建议',
  STOP: '教师停止本次支架',
  CORRECT: '本人更正困难',
  SEEN: '本人已阅读',
  ADOPT: '本人选择采用',
  SKIP: '本人暂不采用',
  PLAN: '本人恢复安排',
  PAUSE: '本人说明中断',
  TRY: '本人说明已尝试',
};
export type Move = keyof typeof steps;
export function recoveryCommand(x: Record<string, unknown>) {
  const move = x.move as Move;
  requireAcademic(Object.hasOwn(steps, move));
  exact(x, [
    'type',
    'id',
    'request',
    'revision',
    'move',
    'message',
    ...(move === 'OFFER' ? ['strategy', 'intensity'] : move === 'CORRECT' ? ['category'] : []),
  ]);
  const strategy = strategies.find((s) => s.code === x.strategy);
  if (move === 'OFFER')
    requireAcademic(
      strategy &&
        ['轻提示', '分步指导', '相似示例'].includes(String(x.intensity)) &&
        typeof x.intensity === 'string',
    );
  return {
    type: 'RECOVERY_STEP' as const,
    id: academicId(x.id),
    request: academicId(x.request),
    revision: academicRevision(x.revision),
    move,
    message: discussionText(x.message, 600),
    ...(move === 'CORRECT' ? { category: category(x.category) } : {}),
    ...(move === 'OFFER' ? { strategy: strategy!.code, intensity: String(x.intensity) } : {}),
  };
}
export type RecoveryHistory = SupportHistory & {
  move?: Move;
  category?: string | null;
  offer?: (typeof strategies)[number] & { version: string; intensity: string };
  workRevision?: string;
};
export function recovery(
  facts: { category?: string | null; preference: string; workRevision?: string },
  history: RecoveryHistory[],
) {
  let kind = facts.category ?? null;
  let decision: Move | undefined;
  let active: RecoveryHistory | undefined;
  let plan: string | undefined;
  let paused = false,
    reviewed = false;
  for (const h of history) {
    if (
      h.move === 'CORRECT' ||
      h.move === 'PAUSE' ||
      (h.action === 'CHOOSE_SUPPORT' && h.choice === 'TEACHER')
    )
      reviewed = false;
    if (h.move === 'PLAN') plan = h.message;
    if (h.move === 'PAUSE') paused = true;
    if (h.move === 'TRY' || h.action === 'CHECK_SUPPORT') paused = false;
    if (h.move === 'CORRECT') kind = h.category ?? null;
    if (h.move === 'OFFER') {
      active = h;
      decision = undefined;
      reviewed = false;
    }
    if (
      h.move === 'CORRECT' ||
      h.move === 'PAUSE' ||
      h.move === 'STOP' ||
      h.action === 'REVIEW_SUPPORT' ||
      h.action === 'SET_SUPPORT_ROUTE' ||
      (h.action === 'CHOOSE_SUPPORT' && h.choice === 'TEACHER')
    ) {
      active = undefined;
      decision = undefined;
    }
    if (h.action === 'REVIEW_SUPPORT') reviewed = h.outcome === 'CONFIRMED';
    if (h.action === 'CHECK_SUPPORT' && h.outcome === 'STUCK') reviewed = false;
    if (h.move === 'SEEN' || h.move === 'ADOPT' || h.move === 'SKIP') decision = h.move;
  }
  const recent = history.slice(
    history
      .map((h) => h.move === 'OFFER' || h.move === 'CORRECT' || h.move === 'PAUSE')
      .lastIndexOf(true) + 1,
  );
  const outcome = recent
    .filter((h) => h.action === 'CHECK_SUPPORT' || h.action === 'REVIEW_SUPPORT')
    .at(-1)?.outcome;
  const needsChange = outcome === 'FOLLOW_UP' || outcome === 'STUCK';
  const requestedTeacher =
    recent.filter((h) => h.action === 'CHOOSE_SUPPORT').at(-1)?.choice === 'TEACHER';
  const previous = history.filter((h) => h.offer).at(-1)?.offer;
  const suggested = requestedTeacher
    ? 'HUMAN'
    : needsChange && facts.preference !== 'TEACHER'
      ? previous?.code === 'RECALL'
        ? 'PRACTICE'
        : 'HUMAN'
      : facts.preference === 'TEACHER'
        ? 'HUMAN'
        : paused
          ? 'RESUME'
          : kind === 'TIME'
            ? 'PLAN'
            : strategies.find((s) => s.forCategory === kind)?.code;
  return {
    kind,
    proposal: active?.offer ?? null,
    advice: active?.message ?? null,
    decision: decision ?? null,
    plan: plan ?? null,
    paused,
    reviewed,
    suggested: suggested ?? null,
    reason: requestedTeacher
      ? '本人选择教师接手'
      : needsChange && facts.preference !== 'TEACHER'
        ? '仍需支持，请教师对照上一轮证据后决定是否调整'
        : facts.preference === 'TEACHER'
          ? '本人希望直接联系教师'
          : paused
            ? '本人说明暂时中断'
            : kind
              ? '根据本人选择的困难类别，供教师核对'
              : '暂无足够证据，请先核对困难',
  };
}
export function recoveryChange(
  command: ReturnType<typeof recoveryCommand>,
  state: ReturnType<typeof recovery>,
  event: string,
) {
  const move = command.move;
  if (move === 'OFFER') {
    const entry = strategies.find((s) => s.code === command.strategy)!;
    return {
      offer: { ...entry, intensity: command.intensity, version: event },
      matched: state.kind,
    };
  }
  if (['STOP', 'SEEN', 'ADOPT', 'SKIP'].includes(move))
    requireAcademic(state.proposal, 'INVALID_STATE');
  if (move === 'SEEN') requireAcademic(!state.decision, 'INVALID_STATE');
  if (move === 'ADOPT' || move === 'SKIP')
    requireAcademic(state.decision !== move, 'INVALID_STATE');
  return { offerRef: state.proposal?.version ?? null };
}

// Rebuild on each authorized read. Each row describes one interval, never a learner score.
export type RecoverySubmission = { id: string; at: string; work: string; version: string };
export function recoveryRounds(
  facts: { workRevision?: string; category?: string | null },
  started: string,
  history: (RecoveryHistory & { reviewedSubmission?: string })[],
  submissions: RecoverySubmission[],
) {
  const start = (
    at: string,
    work: string,
    kind: string | null,
    trigger: string,
    offer?: RecoveryHistory['offer'],
  ) => ({
    at,
    work,
    kind,
    trigger,
    offer: offer ?? null,
    choice: null as Move | null,
    report: null as string | null,
    attempted: false,
    plan: null as string | null,
    submission: null as RecoverySubmission | null,
    review: null as null | { outcome: string; at: string; submission: string; message: string },
  });
  let row = start(started, facts.workRevision ?? '0', facts.category ?? null, 'REQUEST');
  const rounds = [row];
  let index = 0;
  // Only the member's in-scope group submissions are supplied, ordered by submission time.
  const advance = (end: number) => {
    while (index < submissions.length && Number(submissions[index].at) <= end) {
      const work = submissions[index++];
      if (Number(work.at) > Number(row.at) && BigInt(work.work) > BigInt(row.work))
        row.submission = work;
    }
  };
  for (const h of history) {
    advance(Number(h.at));
    if (
      h.move === 'OFFER' ||
      h.move === 'CORRECT' ||
      h.move === 'PAUSE' ||
      h.move === 'STOP' ||
      (h.action === 'CHOOSE_SUPPORT' && h.choice === 'TEACHER')
    ) {
      row = start(
        h.at,
        h.workRevision ?? row.work,
        h.move === 'CORRECT' ? (h.category ?? null) : row.kind,
        h.move ?? 'TEACHER',
        h.move === 'OFFER' ? h.offer : undefined,
      );
      rounds.push(row);
    }
    if (h.move === 'PLAN') row.plan = h.message;
    if (h.move === 'TRY') row.attempted = true;
    if (h.move === 'SEEN' || h.move === 'SKIP' || h.move === 'ADOPT') {
      row.choice = h.move;
      if (h.move === 'ADOPT') {
        row.work = h.workRevision ?? row.work;
        row.submission = null;
        row.report = null;
        row.attempted = false;
      }
    }
    if (h.action === 'CHECK_SUPPORT') row.report = h.outcome ?? null;
    if (h.action === 'REVIEW_SUPPORT' && h.reviewedSubmission && h.outcome)
      row.review = {
        outcome: h.outcome,
        at: h.at,
        submission: h.reviewedSubmission,
        message: h.message,
      };
  }
  advance(Infinity);
  return rounds;
}
