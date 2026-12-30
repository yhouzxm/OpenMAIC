import { academicId, requireAcademic } from '../academic/model';
import { exact } from '../quiz/model';

export const stages = ['START', 'PRACTICE', 'SUBMITTED', 'FEEDBACK', 'RETRY'] as const;
export type Stage = (typeof stages)[number];
export type Ratings = { confidence: number; mood: number; difficulty: number };
export type Moment = {
  type: 'LEARNING_MOMENT';
  id: string;
  token: string;
  decision: 'BEGIN' | 'SKIP' | 'ANSWER';
  ratings: Ratings | null;
};
export function parseMoment(x: Record<string, unknown>): Moment {
  exact(x, ['type', 'id', 'token', 'decision', 'ratings']);
  requireAcademic(
    x.type === 'LEARNING_MOMENT' && typeof x.token === 'string' && /^[a-f0-9]{64}$/.test(x.token),
  );
  if (x.decision === 'ANSWER') {
    exact(x.ratings, ['confidence', 'mood', 'difficulty']);
    for (const n of Object.values(x.ratings))
      requireAcademic(typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5);
  } else requireAcademic((x.decision === 'SKIP' || x.decision === 'BEGIN') && x.ratings === null);
  return { ...x, id: academicId(x.id) } as Moment;
}
export function momentStage(work: string, submitted: string | null, feedback: boolean): Stage {
  if (!submitted) return work === '1' ? 'START' : 'PRACTICE';
  if (BigInt(work) > BigInt(submitted)) return 'RETRY';
  return feedback ? 'FEEDBACK' : 'SUBMITTED';
}
export function localDay(at: number) {
  return new Date(at + 8 * 3600000).toISOString().slice(0, 10);
}
export interface Sample {
  stage: Stage;
  at: number;
  ratings: Ratings | null;
  decision: 'BEGIN' | 'SKIP' | 'ANSWER';
  work: string;
  id: string;
}
export const windowMs = 15 * 60000;
export function availability(rows: Sample[], stage: Stage, now: number, work: string) {
  const day = localDay(now);
  const today = rows.filter((x) => localDay(x.at) === day);
  if (today.some((x) => x.decision === 'SKIP')) return 'SKIPPED';
  const latest = today.find((x) => x.stage === stage);
  if (latest?.ratings) return 'DONE';
  if (latest) return now - latest.at < windowMs && latest.work === work ? 'ACTIVE' : 'EXPIRED';
  if (new Set(today.map((x) => x.stage)).size >= 3) return 'LIMIT';
  return 'OPEN';
}
export function readings(events: Sample[], stage: Stage, now: number, work: string) {
  const seen = new Set<string>();
  return events.flatMap((e) => {
    const k = localDay(e.at) + e.stage;
    if (seen.has(k)) return [];
    seen.add(k);
    const active =
      e.stage === stage &&
      localDay(e.at) === localDay(now) &&
      e.work === work &&
      now - e.at < windowMs;
    return [
      { ...e, status: e.decision === 'BEGIN' ? (active ? 'ACTIVE' : 'EXPIRED') : e.decision },
    ];
  });
}
// Suggestions are determined locally from explicit choices, never a psychological classification.
export function nextStep(rows: Sample[]) {
  const last = rows[0]?.ratings;
  if (!last) return null;
  const difficult = (r: Ratings) => r.difficulty >= 4 || r.confidence <= 2;
  if (difficult(last) && rows[1]?.ratings && difficult(rows[1].ratings)) return 'TEACHER';
  if (last.mood <= 2) return 'PAUSE';
  if (difficult(last)) return 'TUTOR';
  return 'PRACTICE';
}

// One observation per participant and stage (latest explicit contribution). No individual export.
export function cohortMoments(entries: { stage: Stage; ratings: Ratings; enrollment: string }[]) {
  return stages.map((stage) => {
    const unique = new Map(
      entries.filter((e) => e.stage === stage).map((e) => [e.enrollment, e.ratings]),
    );
    if (unique.size < 5) return { stage, n: null };
    const mean = (key: keyof Ratings) =>
      Number(([...unique.values()].reduce((sum, r) => sum + r[key], 0) / unique.size).toFixed(1));
    return {
      stage,
      n: unique.size,
      confidence: mean('confidence'),
      difficulty: mean('difficulty'),
      mood: mean('mood'),
    };
  });
}

// Both values must come from the same enrollment and approved study. No cross-student pairing.
export function pairedMoments(entries: Parameters<typeof cohortMoments>[0]) {
  const first = new Map<string, Ratings>();
  const last = new Map<string, Ratings>();
  for (const e of entries) {
    if (e.stage === 'START' && !first.has(e.enrollment)) first.set(e.enrollment, e.ratings);
    if (e.stage === 'FEEDBACK' && first.has(e.enrollment)) last.set(e.enrollment, e.ratings);
  }
  if (last.size < 5) return null;
  const delta = (k: keyof Ratings) =>
    Number(
      ([...last].reduce((sum, [key, r]) => sum + r[k] - first.get(key)![k], 0) / last.size).toFixed(
        1,
      ),
    );
  return {
    n: last.size,
    confidence: delta('confidence'),
    mood: delta('mood'),
    difficulty: delta('difficulty'),
  };
}
