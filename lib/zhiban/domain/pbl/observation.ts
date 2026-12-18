import { requireAcademic } from '../academic/model';
import { discussionText } from '../discussion/model';
import { exact } from '../quiz/model';
import { strategies } from './recovery';

// These are optional observation categories, not a scoring instrument.
export const axes = [
  'GOAL',
  'CONTINUITY',
  'RESUME',
  'ATTEMPT',
  'HELP',
  'STRATEGY',
  'TEAM',
  'TRANSFER',
];
export function protocol(raw: unknown) {
  exact(raw, ['version', 'dimensions', 'condition', 'scope', 'retention', 'limits', 'approved']);
  const { dimensions, condition } = raw;
  requireAcademic(
    Array.isArray(dimensions) &&
      dimensions.length > 0 &&
      dimensions.every((d) => axes.includes(d)) &&
      new Set(dimensions).size === dimensions.length,
  );
  requireAcademic(
    typeof condition === 'string' &&
      ['USUAL', 'SINGLE', 'SEQUENCE', 'PERSONAL'].includes(condition) &&
      raw.approved === true,
  );
  return {
    version: discussionText(raw.version, 60),
    dimensions: dimensions as string[],
    condition,
    scope: discussionText(raw.scope, 500),
    retention: discussionText(raw.retention, 300),
    limits: discussionText(raw.limits, 500),
    approved: true,
  };
}
export type Protocol = ReturnType<typeof protocol>;
type Entry = {
  action: string;
  move: string | null;
  strategy: string | null;
  edition: string | null;
  outcome: string | null;
  choice: string | null;
  steps: number | null;
  success: number | null;
};
export function observe(plan: Protocol, events: Entry[]) {
  const count = (action: string, move?: string) =>
    events.filter((e) => e.action === action && (!move || e.move === move)).length || null;
  const chosen = events.filter((e) => e.action === 'RECOVERY_STEP' && e.move === 'ADOPT');
  const labels = chosen.flatMap((e) =>
    strategies.some((s) => s.code === e.strategy && s.edition === e.edition)
      ? [e.strategy + '@' + e.edition]
      : [],
  );
  const evidence: Record<string, number | string | null> = {
    GOAL: count('RECOVERY_STEP', 'PLAN'),
    CONTINUITY: count('RECOVERY_STEP', 'PAUSE'),
    RESUME:
      events.filter((e) => e.action === 'CHECK_SUPPORT' && e.outcome === 'RESUMED').length || null,
    ATTEMPT: count('RECOVERY_STEP', 'TRY'),
    HELP: count('REQUEST_SUPPORT'),
    STRATEGY: labels.join(';') || null,
    TEAM: count('PROJECT_STEP', 'HANDOFF'),
    TRANSFER: count('PROJECT_STEP', 'TRANSFER'),
  };
  if (plan.dimensions.includes('STRATEGY')) {
    evidence.guide_single =
      events.filter((e) => e.action === 'RECOVERY_GUIDE' && e.success === 1 && e.steps === 1)
        .length || null;
    evidence.guide_paired =
      events.filter((e) => e.action === 'RECOVERY_GUIDE' && e.success === 2).length || null;
    evidence.teacher_reviews = count('REVIEW_SUPPORT');
  }
  return Object.fromEntries(
    Object.entries(evidence).filter(
      ([key]) => plan.dimensions.includes(key) || !axes.includes(key),
    ),
  );
}
