import { describe, it, expect } from 'vitest';
import { v7 } from 'uuid';
import { pblCommand } from '../../../lib/zhiban/domain/pbl/model';
import {
  availability,
  readings,
  momentStage,
  cohortMoments,
  pairedMoments,
  localDay,
  nextStep,
  windowMs,
  type Sample,
} from '../../../lib/zhiban/domain/pbl/moments';
const now = Date.UTC(2026, 11, 26, 5);
const ratings = { confidence: 1, mood: 3, difficulty: 4 };
const start: Sample = {
  id: v7(),
  at: now,
  stage: 'START',
  work: '1',
  decision: 'BEGIN',
  ratings: null,
};
const done: Sample = { ...start, id: v7(), at: now + 1, ratings, decision: 'ANSWER' };
const cmd = {
  type: 'LEARNING_MOMENT',
  id: v7(),
  token: 'a'.repeat(64),
  decision: 'ANSWER',
  ratings,
};
describe('event-triggered optional PBL moment', () => {
  it('accepts three bounded self reports, no fields supplied by a third party', () => {
    expect(pblCommand(cmd)).toMatchObject(cmd);
    for (const invalid of [0, 6, NaN, 2.4, true, '3', null])
      expect(() => pblCommand({ ...cmd, ratings: { ...ratings, mood: invalid } })).toThrow();
    for (const extra of [
      { actor: v7() },
      { stage: 'START' },
      { score: 3 },
      { decision: 'SKIP' },
      { decision: 'BEGIN' },
      { ratings: { confidence: 1, mood: 4 } },
      { ratings: { ...ratings, note: 'private' } },
    ])
      expect(() => pblCommand({ ...cmd, ...extra })).toThrow();
  });
  it('distinguishes skip, expired, not triggered and complete', () => {
    expect(availability([], 'START', now, '1')).toBe('OPEN');
    expect(availability([start], 'START', now + windowMs - 1, '1')).toBe('ACTIVE');
    expect(availability([start], 'START', now + windowMs, '1')).toBe('EXPIRED');
    expect(availability([start], 'START', now, '2')).toBe('EXPIRED');
    expect(availability([done, start], 'START', now + 10, '1')).toBe('DONE');
    expect(availability([{ ...start, decision: 'SKIP' }], 'FEEDBACK', now, '5')).toBe('SKIPPED');
    expect(readings([done, start], 'FEEDBACK', now + 10, '5')).toHaveLength(1);
    expect(readings([start], 'FEEDBACK', now + 1, '5')[0].status).toBe('EXPIRED');
  });
  it('resets on Beijing midnight and caps distinct stages', () => {
    const before = Date.UTC(2026, 11, 26, 15, 59, 59, 999);
    expect(localDay(before + 1)).toBe('2026-12-27');
    expect(availability([{ ...start, at: before }], 'START', before + 1, '1')).toBe('OPEN');
    expect(
      availability(
        [done, start, { ...done, stage: 'PRACTICE' }, { ...done, stage: 'SUBMITTED' }],
        'FEEDBACK',
        now + 10,
        '8',
      ),
    ).toBe('LIMIT');
  });
  it('pins feedback and retry to work versions', () => {
    expect(momentStage('1', null, false)).toBe('START');
    expect(momentStage('3', null, false)).toBe('PRACTICE');
    expect(momentStage('3', '3', false)).toBe('SUBMITTED');
    expect(momentStage('3', '3', true)).toBe('FEEDBACK');
    expect(momentStage('4', '3', true)).toBe('RETRY');
  });
  it('never infers from missing or skipped reports', () => {
    expect(nextStep([start, done])).toBeNull();
    expect(nextStep([done, start, done])).toBe('TUTOR');
    expect(nextStep([done, done])).toBe('TEACHER');
    expect(nextStep([{ ...done, ratings: { ...ratings, mood: 1 } }])).toBe('PAUSE');
  });
  it('requires separate positive donation and suppresses small groups per stage', () => {
    const share = {
      type: 'STUDY_MOMENT',
      id: v7(),
      study: v7(),
      revision: '1',
      sample: v7(),
      confirmed: true,
    };
    expect(pblCommand(share)).toMatchObject(share);
    expect(() => pblCommand({ ...share, confirmed: false })).toThrow();
    expect(() => pblCommand({ ...share, ratings })).toThrow();
    const entries = Array.from({ length: 5 }, (_, i) => ({
      stage: 'START' as const,
      enrollment: String(i),
      ratings,
    }));
    expect(cohortMoments([...entries.slice(0, 4), entries[0]])[0]).toEqual({
      stage: 'START',
      n: null,
    });
    expect(
      cohortMoments([...entries, { ...entries[0], ratings: { ...ratings, mood: 5 } }])[0],
    ).toEqual({ stage: 'START', n: 5, ...ratings, mood: 3.4 });
  });
  it('pairs only matching enrollments with a later feedback observation', () => {
    const entries = Array.from({ length: 5 }, (_, i) => ({
      stage: 'START' as const,
      enrollment: String(i),
      ratings,
    }));
    const feedback = entries.map((e) => ({
      ...e,
      stage: 'FEEDBACK' as const,
      ratings: { confidence: 3, mood: 3, difficulty: 1 },
    }));
    expect(pairedMoments([...feedback, ...entries])).toBeNull();
    expect(
      pairedMoments([...entries, ...feedback.slice(1), { ...feedback[0], enrollment: 'other' }]),
    ).toBeNull();
    expect(pairedMoments([...entries, ...feedback])).toEqual({
      n: 5,
      confidence: 2,
      mood: 0,
      difficulty: -3,
    });
  });
});
