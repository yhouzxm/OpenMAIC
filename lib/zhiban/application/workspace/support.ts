import { parseMoment } from '../../domain/pbl/moments';
import { academicId, requireAcademic } from '../../domain/academic/model';

import { difficulties } from '../../domain/pbl/recovery';
const strategies = [
  'EXPLAIN',
  'EXAMPLE',
  'HINT',
  'STEPS',
  'PLAN',
  'PRACTICE',
  'REMEDIATION',
  'FOLLOW_UP',
];
export type SupportState = 'PENDING' | 'WAITING' | 'MORE' | 'REVIEW' | 'CLOSED';
export type SupportEvidence = {
  attempt: string | null;
  revision: string | null;
  submission: string | null;
  version: number | null;
  practice: number | null;
  impact?: number;
};
export interface SupportStep {
  action: string;
  evidence: SupportEvidence;
}
export function supportCommand(input: unknown) {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const x = input as Record<string, unknown>;
  const source = x.source;
  requireAcademic(
    source === undefined ||
      source === 'LECTURE' ||
      source === 'INTERACTIVE' ||
      source === 'CLASSROOM',
  );
  const exact = (fields: string[]) =>
    requireAcademic(
      Object.keys(x).sort().join('|') ===
        ['action', 'offering', 'activity', 'version', ...(source ? ['source'] : []), ...fields]
          .sort()
          .join('|'),
    );
  const text = (s: unknown, max: number) => {
    requireAcademic(
      typeof s === 'string' &&
        s.trim() &&
        s.length <= max &&
        s.isWellFormed() &&
        !/[\x00-\x09\x0b-\x1f\x7f]/.test(s),
    );
    return s.trim();
  };
  const action = text(x.action, 12);
  if (action === 'TREND' || action === 'DECISIONS') {
    requireAcademic(Object.keys(x).sort().join('|') === 'action|offering');
    return { trend: true as const, action, offering: academicId(x.offering) };
  }
  const version = x.version;
  requireAcademic(typeof version === 'number' && Number.isSafeInteger(version) && version > 0);
  const base = {
    action,
    offering: academicId(x.offering),
    activity: academicId(x.activity),
    version,
    source,
  } as const;
  if (action === 'MOMENT') {
    if (x.decision === 'VIEW') {
      exact(['decision']);
      return { ...base, source, sampling: null } as const;
    }
    exact(['decision', 'token', 'ratings']);
    return {
      ...base,
      source,
      sampling: parseMoment({
        type: 'LEARNING_MOMENT',
        id: base.activity,
        decision: x.decision,
        token: x.token,
        ratings: x.ratings,
      }),
    } as const;
  }
  if (action === 'CONTEXT') {
    exact([]);
    return base;
  }
  const impactFields = Object.hasOwn(x, 'impact') ? ['impact'] : [];
  const impact = x.impact;
  if (impactFields.length)
    requireAcademic(
      typeof impact === 'number' && Number.isInteger(impact) && impact >= 1 && impact <= 5,
    );
  const report = typeof impact === 'number' ? { impact } : {};
  if (action === 'SEND') {
    exact(['confirmed', 'token', 'difficulty', 'message', ...impactFields]);
    requireAcademic(
      x.confirmed === true &&
        (x.difficulty === null ||
          (typeof x.difficulty === 'string' && difficulties.includes(x.difficulty))),
    );
    return {
      ...base,
      ...report,
      token: text(x.token, 64),
      difficulty: x.difficulty,
      message: text(x.message, 800),
    };
  }
  const target = { ...base, id: academicId(x.id) };
  if (action === 'DETAIL') {
    exact(['id']);
    return target;
  }
  const keys = ['id', 'revision'];
  requireAcademic(Number.isSafeInteger(x.revision) && Number(x.revision) > 0);
  const cmd = { ...target, revision: Number(x.revision) };
  if (action === 'REPLY') {
    exact([...keys, 'message', 'nextStep', 'strategy']);
    const strategy = text(x.strategy, 20);
    requireAcademic(strategies.includes(strategy));
    return { ...cmd, strategy, nextStep: text(x.nextStep, 400), message: text(x.message, 800) };
  }
  if (action === 'CLOSE' || action === 'REVIEW') {
    exact([...keys, 'message', 'token']);
    return { ...cmd, token: text(x.token, 64), message: text(x.message, 800) };
  }
  if (action === 'MORE') {
    exact([...keys, 'message', ...impactFields]);
    return { ...cmd, ...report, message: text(x.message, 800) };
  }
  requireAcademic(['RECEIVED', 'ADOPTED', 'RESOLVED'].includes(action));
  exact(keys);
  return cmd;
}
export type SupportCommand = ReturnType<typeof supportCommand>;

export function supportFacts(steps: SupportStep[], current: SupportEvidence) {
  const round = steps.slice(steps.findLastIndex((s) => s.action === 'REPLY'));
  const replied = round[0]?.action === 'REPLY';
  const baseline = round[0]?.evidence;
  const has = (action: string) => replied && round.some((s) => s.action === action);
  const submitted = !!(replied && current.submission && baseline.submission !== current.submission);
  return {
    replied,
    received: has('RECEIVED'),
    adopted: has('ADOPTED'),
    resolved: has('RESOLVED') && !has('MORE'),
    more: has('MORE'),
    reviewed: has('REVIEW') || has('CLOSE'),
    submitted,
    revised: submitted && !!baseline.submission && baseline.attempt === current.attempt,
    studied: !!(
      replied &&
      current.attempt &&
      (baseline.attempt !== current.attempt || baseline.revision !== current.revision || submitted)
    ),
  };
}
export function advanceSupport(
  state: SupportState,
  action: string,
  teacher: boolean,
  facts: ReturnType<typeof supportFacts>,
): SupportState {
  requireAcademic(teacher === ['REPLY', 'CLOSE', 'REVIEW'].includes(action), 'FORBIDDEN');
  requireAcademic(state !== 'CLOSED', 'CONFLICT');
  if (action === 'REPLY') return 'WAITING';
  requireAcademic(facts.replied, 'CONFLICT');
  if (action === 'REVIEW' || action === 'CLOSE') {
    requireAcademic(
      !facts.more && (facts.received || facts.adopted || facts.resolved || facts.studied),
      'CONFLICT',
    );
    if (action === 'CLOSE') {
      requireAcademic(facts.resolved || facts.adopted || facts.studied, 'CONFLICT');
      return 'CLOSED';
    }
    requireAcademic(!facts.reviewed, 'CONFLICT');
    return 'WAITING';
  }
  requireAcademic(!facts.more, 'CONFLICT');
  if (action === 'MORE') return 'MORE';
  requireAcademic(
    action === 'RECEIVED'
      ? !facts.received
      : action === 'ADOPTED'
        ? !facts.adopted
        : action === 'RESOLVED' && !facts.resolved,
    'CONFLICT',
  );
  return action === 'RECEIVED' ? state : 'REVIEW';
}

// Operational ordering of open requests, never a score for a person.
// Columns count distinct Beijing dates with explicit requests on the same thread.
export const supportBands = [
  [1, 1, 1, 2, 2],
  [1, 1, 2, 2, 3],
  [2, 2, 2, 3, 3],
  [2, 3, 3, 4, 4],
  [3, 3, 4, 4, 4],
] as const;
export function supportPriority(state: SupportState, days: number, impact: number | null) {
  if (
    !['PENDING', 'MORE'].includes(state) ||
    !Number.isInteger(days) ||
    days < 1 ||
    !impact ||
    !Number.isInteger(impact) ||
    impact < 1 ||
    impact > 5
  )
    return null;
  const column = days === 1 ? 0 : days === 2 ? 1 : days <= 4 ? 2 : days <= 7 ? 3 : 4;
  return { column, row: impact - 1, level: supportBands[impact - 1][column] };
}
