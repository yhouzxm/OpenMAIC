import { academicId, academicRevision, requireAcademic } from '../academic/model';
import { discussionText as text } from '../discussion/model';
import { exact } from '../quiz/model';
import { risky } from '../tutor/knowledge';

export const roles = {
  PROJECT: '项目导师：把驱动问题拆成一项可验证的假设和判断条件，不给最终结论。',
  SUBJECT: '专业导师：解释资料中的关键概念，指出验证假设需要核对什么。',
  COACH: '实践教练：用模拟数据设计一次反例核查，指出观察与推测的界限，禁止现场设备操作。',
  REVIEW: '评价专家：结合交付要求给出自检问题，不推测学生表现，不打分。',
  PLANNER: '学习管家：安排适合短时学习的一个步骤和中断时应保存的依据。',
  PEER: '学习伙伴：从原文换一个核查角度，把一个容易忽略的条件改写成留给同伴的异步讨论问题。',
  SUPPORT: '学习支持助手：给出可选的小提示和何时向教师求助的判断条件。',
};
export type GuideRole = keyof typeof roles;

// Scope each request to its approved route, including roles reused on other routes.
export const projectQuestions: Partial<Record<string, Partial<Record<GuideRole, string>>>> = {
  DIRECTION: {
    PROJECT:
      '请保留 passage 中的方法名，复述原文第一项核对要求，再把它改写成一个假设该条件不成立时能用原记录检查的问题。',
    SUBJECT: '从 passage 复述与上一问题有关的比较条件，并把原文对照要求改写为一个核实依据的问题。',
  },
  CONCEPT: {
    SUBJECT: '复述 passage 中的方法名称和关键比较条件，再将该条件改写成一个核对问题。',
    COACH:
      '承接前一步的比较条件，复述 passage 中不能直接下结论的情形。只把原文这个反例改写为区分观察和推测的自查问题。',
  },
  QUALITY: {
    REVIEW: '复述 passage 中一条核对要求，将这条要求改成提交前能逐项核实的自查问句。',
    COACH:
      '承接上一步自查问题，复述 passage 中对应的原始核查步骤，并用原文中的反例向我追问需要复核什么。',
  },
  TIME: {
    PLANNER:
      '仅从 passage 提取第一步核对动作，作为一次短练习。把这一步涉及的原文字段改写成中断前可自行记录的检查问题。',
    PROJECT:
      '承接上一步的记录字段，复述 passage 中下一步的比较条件，再改写成恢复学习时可用记录验证的小问题。',
  },
  VERIFY: {
    COACH: '请从讲义选一个核查条件，假设只改变这个条件，我该如何区分观察和推测？',
    REVIEW:
      '请复述 passage 中与上一步相关的一条原文条件，再把该条件改成一条自查问句。只问是否核对了原文要求的项目，不判断作品是否达标。',
  },
  TEAM: {
    PEER: '请保留 passage 中的方法名称，复述原文要求核对的记录字段，再把其中一个字段改写成给接班同伴的一句检查问句。只做原文改写，不代替同伴发言。',
    SUPPORT:
      '承接上一步提到的字段，用自己的话复述 passage 中核对该字段的方法，再把该方法改写成记录缺项时可以问老师的一句具体问题。只用原文中的核对条件。',
  },
  HELP: {
    SUPPORT:
      '我想读懂讲义里的方法。请用自己的话复述 passage 中第一步要核对的内容，然后把这一步改成我遇到记录缺项时可以问老师的一句具体问题。只用原文中的核对条件。',
    PROJECT:
      '上一步提到了一个核对条件。请从 passage 复述该条件对应的核查方法，并将它改写为一个检查原始记录的小问题。保留方法名称和要检查的字段。',
  },
};
export const routes: Record<string, GuideRole[]> = {
  DIRECTION: ['PROJECT', 'SUBJECT'],
  CONCEPT: ['SUBJECT', 'COACH'],
  VERIFY: ['COACH', 'REVIEW'],
  QUALITY: ['REVIEW', 'COACH'],
  TIME: ['PLANNER', 'PROJECT'],
  TEAM: ['PEER', 'SUPPORT'],
  HELP: ['SUPPORT', 'PROJECT'],
};
export const levels = ['独立尝试', '轻提示', '分步指导', '相似示例'];
export function taskId(value: unknown) {
  requireAcademic(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value));
  return value;
}
export function pathway(raw: unknown) {
  if (raw === undefined) return undefined;
  exact(raw, ['topic', 'pin', 'limit', 'minutes', 'cases', 'rubric', 'transfer']);
  const { pin, limit, minutes } = raw;
  requireAcademic(pin === null || (typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin)));
  requireAcademic(limit === 0 || limit === 1 || limit === 2);
  requireAcademic(limit === 0 || pin !== null);
  requireAcademic(
    typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440,
  );
  const topic = text(raw.topic, 120);
  requireAcademic(!risky(topic));
  return {
    topic,
    pin,
    limit,
    minutes,
    cases: text(raw.cases, 800),
    rubric: text(raw.rubric, 800),
    transfer: text(raw.transfer, 800),
  };
}
export function guidance(raw: unknown) {
  const linked = !!raw && typeof raw === 'object' && Object.hasOwn(raw, 'support');
  exact(raw, [
    'type',
    'id',
    'task',
    'revision',
    'route',
    'level',
    'count',
    ...(linked ? ['support', 'offer'] : []),
  ]);
  const { route, level, count } = raw;
  requireAcademic(
    raw.type === 'PBL_GUIDE' && typeof route === 'string' && Object.hasOwn(routes, route),
  );
  requireAcademic(
    typeof level === 'string' && levels.slice(1).includes(level) && (count === 1 || count === 2),
  );
  return {
    id: academicId(raw.id),
    revision: academicRevision(raw.revision),
    task: taskId(raw.task),
    level,
    sequence: routes[route].slice(0, count),
    route,
    link: linked
      ? { request: academicId(raw.support), offer: academicId(raw.offer), route, level, count }
      : null,
  };
}
export const actions = [
  'CLAIM',
  'RELEASE',
  'RELIEF',
  'HANDOFF',
  'ACCEPT',
  'OBJECT',
  'ADD',
  'TRANSFER',
  'COORDINATE',
  'WINDOW',
  'AMEND',
  'SHARE',
  'COMPARE',
  'FEATURE',
  'WITHDRAW',
  'REVISIT',
] as const;
type Action = (typeof actions)[number];
export function step(raw: Record<string, unknown>) {
  const common = ['type', 'id', 'revision', 'task', 'action'];
  const action = raw.action as Action;
  requireAcademic(actions.includes(action));
  const extra =
    action === 'HANDOFF'
      ? ['basis', 'issues', 'next', 'contribution', 'level']
      : action === 'TRANSFER' || action === 'REVISIT'
        ? ['basis', 'level']
        : action === 'SHARE'
          ? ['conditions', 'consent']
          : action === 'COMPARE'
            ? ['conditions']
            : [];
  const reply = [
    'RELIEF',
    'ACCEPT',
    'OBJECT',
    'ADD',
    'AMEND',
    'COMPARE',
    'FEATURE',
    'WITHDRAW',
    'REVISIT',
  ].includes(action);
  exact(raw, [...common, 'note', ...extra, ...(reply ? ['parent'] : [])]);
  if (action === 'SHARE') requireAcademic(raw.consent === true);
  if (extra.includes('level'))
    requireAcademic(typeof raw.level === 'string' && levels.includes(raw.level));
  return {
    type: 'PROJECT_STEP' as const,
    id: academicId(raw.id),
    revision: academicRevision(raw.revision),
    task: taskId(raw.task),
    action,
    note: text(raw.note, 800),
    ...(reply ? { parent: academicId(raw.parent) } : {}),
    ...(action === 'SHARE' ? { consent: true } : {}),
    ...(extra.includes('conditions') ? { conditions: text(raw.conditions, 300) } : {}),
    ...(extra.includes('level') ? { basis: text(raw.basis, 500), level: String(raw.level) } : {}),
    ...(action === 'HANDOFF'
      ? {
          issues: text(raw.issues, 500),
          next: text(raw.next, 500),
          contribution: text(raw.contribution, 500),
        }
      : {}),
  };
}
export type Step = ReturnType<typeof step>;
export interface Prior {
  id: string;
  actor_id: string;
  facts: { action: Action; workRevision: string };
}
export function checkStep(c: Step, member: string, prior: Prior | undefined, work: string) {
  const owner = prior?.actor_id === member;
  const open = prior?.facts.action === 'HANDOFF';
  const available = !prior || ['RELEASE', 'RELIEF'].includes(prior.facts.action);
  if (c.action === 'RELIEF') {
    requireAcademic(!available && prior?.id === c.parent, 'CONFLICT');
    return;
  }
  if (c.action === 'CLAIM') requireAcademic(available, 'CONFLICT');
  if (c.action === 'RELEASE' || c.action === 'HANDOFF')
    requireAcademic(owner && !available, 'CONFLICT');
  if (c.parent) {
    requireAcademic(
      open && prior?.id === c.parent && prior.facts.workRevision === work,
      'CONFLICT',
    );
    if (c.action !== 'ADD') requireAcademic(!owner, 'FORBIDDEN');
  }
}

// A follow-up compares a changed condition with the learner's own previous explanation.
export const revisitDelay = 86400000;
export function checkReference(
  c: Step,
  actor: string,
  ref: {
    actor_id: string;
    created_at: string;
    facts: { action: Action; submission: string | null };
  },
  submission: string | null,
  now: number,
) {
  const own = ref.actor_id === actor;
  const target = ref.facts.action;
  if (c.action === 'AMEND') requireAcademic(own && target === 'HANDOFF', 'FORBIDDEN');
  else if (c.action === 'WITHDRAW')
    requireAcademic(own && (target === 'SHARE' || target === 'COMPARE'), 'FORBIDDEN');
  else if (c.action === 'REVISIT') {
    requireAcademic(own && target === 'TRANSFER', 'FORBIDDEN');
    requireAcademic(
      submission &&
        ref.facts.submission === submission &&
        now >= Number(ref.created_at) + revisitDelay,
      'INVALID_STATE',
    );
  } else requireAcademic(!own && target === 'SHARE', 'FORBIDDEN');
}
